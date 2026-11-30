begin;

create table public.sale_returns (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  branch_id uuid not null references public.branches(id),
  sale_id uuid not null references public.sales(id),
  sale_item_id uuid not null unique references public.sale_items(id),
  return_number text not null,
  mode text not null check (mode in ('refund','exchange')),
  disposition text not null check (disposition in ('available','repair_needed','not_sellable')),
  reason text not null check (char_length(reason) between 5 and 1000),
  original_amount numeric(14,2) not null check (original_amount > 0),
  original_cost numeric(14,2) not null default 0 check (original_cost >= 0),
  replacement_stock_item_id uuid references public.stock_items(id),
  replacement_product_name text not null default '',
  replacement_barcode text not null default '',
  replacement_price numeric(14,2) not null default 0 check (replacement_price >= 0),
  replacement_cost numeric(14,2) not null default 0 check (replacement_cost >= 0),
  payment_method text not null check (payment_method in ('cash','transfer','qris','debit','other')),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (organization_id, return_number),
  check ((mode='refund' and replacement_stock_item_id is null and replacement_price=0) or
         (mode='exchange' and replacement_stock_item_id is not null and replacement_price>0))
);

create index sale_returns_branch_date_idx on public.sale_returns(branch_id,created_at desc);
create index sale_returns_sale_idx on public.sale_returns(sale_id,created_at desc);
alter table public.sale_returns enable row level security;
grant select on public.sale_returns to authenticated;
create policy sale_returns_read_member on public.sale_returns for select to authenticated
  using (private.is_owner(organization_id) or private.is_central_admin(organization_id) or private.can_operate_branch(branch_id));

create function private.process_sale_return(
  _request_id uuid,
  _sale_item_id uuid,
  _mode text,
  _disposition text,
  _reason text,
  _replacement_stock_item_id uuid,
  _payment_method text
)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  v_uid uuid := (select auth.uid());
  v_role text;
  v_org uuid;
  v_sale public.sales%rowtype;
  v_line public.sale_items%rowtype;
  v_old public.stock_items%rowtype;
  v_new public.stock_items%rowtype;
  v_return_id uuid;
  v_return_number text;
  v_original_cost numeric(14,2);
  v_replacement_cost numeric(14,2) := 0;
  v_replacement_price numeric(14,2) := 0;
  v_replacement_name text := '';
  v_cash_delta numeric(14,2);
  v_direction text;
  v_category text;
  v_description text;
begin
  if _request_id is null or _sale_item_id is null then raise exception 'Data retur belum lengkap.'; end if;
  if _mode not in ('refund','exchange') then raise exception 'Pilih retur uang atau tukar unit.'; end if;
  if _disposition not in ('available','repair_needed','not_sellable') then raise exception 'Kondisi barang retur tidak valid.'; end if;
  if char_length(btrim(coalesce(_reason,''))) not between 5 and 1000 then raise exception 'Alasan retur wajib diisi (5–1000 karakter).'; end if;
  if _payment_method not in ('cash','transfer','qris','debit','other') then raise exception 'Metode pembayaran tidak valid.'; end if;

  select p.organization_id,p.role into v_org,v_role from public.profiles p where p.id=v_uid;
  if v_org is null or v_role<>'central_admin' or not private.is_central_admin(v_org) then raise exception 'Retur atau tukar barang hanya dapat diproses Admin Pusat.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_org::text||':sale-return:'||_request_id::text,0));
  select r.id into v_return_id from public.sale_returns r where r.id=_request_id;
  if found then
    if exists(select 1 from public.sale_returns r where r.id=_request_id and r.sale_item_id=_sale_item_id and r.mode=_mode
        and r.disposition=_disposition and r.reason=btrim(_reason)
        and r.replacement_stock_item_id is not distinct from case when _mode='exchange' then _replacement_stock_item_id end
        and r.payment_method=_payment_method) then return v_return_id; end if;
    raise exception 'ID permintaan retur sudah digunakan.';
  end if;

  select * into v_line from public.sale_items where id=_sale_item_id for update;
  if not found or v_line.stock_item_id is null or v_line.quantity<>1 then
    raise exception 'Retur saat ini hanya untuk laptop berserial/barcode yang terjual satu unit.';
  end if;
  select * into v_sale from public.sales where id=v_line.sale_id for update;
  if not found or v_sale.organization_id<>v_org then raise exception 'Nota penjualan tidak ditemukan.'; end if;
  if v_sale.paid_amount < v_sale.total then raise exception 'Lunasi atau selesaikan piutang nota sebelum memproses retur.'; end if;
  if exists(select 1 from public.sale_returns r where r.sale_item_id=v_line.id) then raise exception 'Unit pada nota ini sudah pernah diretur atau ditukar.'; end if;
  select * into v_old from public.stock_items where id=v_line.stock_item_id for update;
  if not found or v_old.organization_id<>v_org or v_old.branch_id<>v_sale.branch_id or v_old.status<>'sold' or v_old.quantity<>0 then
    raise exception 'Unit harus tercatat terjual dan dikembalikan ke cabang asal.';
  end if;
  if not exists(select 1 from public.products p where p.id=v_old.product_id and p.organization_id=v_org and lower(btrim(p.category))='laptop') then
    raise exception 'Retur / tukar melalui fitur ini hanya tersedia untuk unit laptop.';
  end if;
  if _mode='exchange' and _replacement_stock_item_id is null then raise exception 'Pilih unit pengganti untuk proses tukar.'; end if;
  if _mode='refund' and _replacement_stock_item_id is not null then raise exception 'Unit pengganti hanya dipilih untuk tukar barang.'; end if;

  select coalesce(nullif(v_old.acquisition_cost,0),p.cost_price,0)
    + coalesce((select sum(r.labor_cost + coalesce((select sum(rp.cost) from public.stock_repair_parts rp where rp.repair_id=r.id),0))
                from public.stock_repairs r where r.stock_item_id=v_old.id and r.status='completed'),0)
    into v_original_cost from public.products p where p.id=v_old.product_id;

  if _mode='exchange' then
    select * into v_new from public.stock_items where id=_replacement_stock_item_id for update;
    if not found or v_new.organization_id<>v_org or v_new.branch_id<>v_sale.branch_id or v_new.id=v_old.id or v_new.status<>'available' or v_new.quantity<>1 then
      raise exception 'Unit pengganti harus tersedia di cabang nota dan belum terjual.';
    end if;
    select p.name,case when v_sale.customer_type='reseller' then p.reseller_price else p.retail_price end,
      coalesce(nullif(v_new.acquisition_cost,0),p.cost_price,0)
      + coalesce((select sum(r.labor_cost + coalesce((select sum(rp.cost) from public.stock_repair_parts rp where rp.repair_id=r.id),0))
                  from public.stock_repairs r where r.stock_item_id=v_new.id and r.status='completed'),0)
      into v_replacement_name,v_replacement_price,v_replacement_cost
      from public.products p where p.id=v_new.product_id and lower(btrim(p.category))='laptop' and p.organization_id=v_org;
    if not found or coalesce(v_replacement_price,0)<=0 then raise exception 'Harga jual unit pengganti belum tersedia.'; end if;
  end if;

  v_return_number := 'RET-'||to_char(now() at time zone 'Asia/Jakarta','YYMMDD-HH24MISS')||'-'||upper(substr(replace(_request_id::text,'-',''),1,5));
  insert into public.sale_returns(id,organization_id,branch_id,sale_id,sale_item_id,return_number,mode,disposition,reason,
      original_amount,original_cost,replacement_stock_item_id,replacement_product_name,replacement_barcode,replacement_price,replacement_cost,payment_method,created_by)
    values(_request_id,v_org,v_sale.branch_id,v_sale.id,v_line.id,v_return_number,_mode,_disposition,btrim(_reason),
      v_line.line_total,v_original_cost,case when _mode='exchange' then v_new.id end,coalesce(v_replacement_name,''),coalesce(v_new.barcode,''),
      v_replacement_price,v_replacement_cost,_payment_method,v_uid);

  update public.stock_items set status=_disposition,quantity=1,
    qc_notes=case when _disposition='available' then qc_notes else left('Retur pelanggan: '||btrim(_reason),2000) end,
    warranty_until=null,warranty_code=null
    where id=v_old.id;
  insert into public.stock_movements(organization_id,branch_id,product_id,stock_item_id,movement_type,quantity,reference,note,created_by)
    values(v_org,v_sale.branch_id,v_old.product_id,v_old.id,'adjustment',1,v_return_number,
      'Retur dari nota '||v_sale.receipt_number||' · '||_disposition||' · '||btrim(_reason),v_uid);
  if _disposition='repair_needed' then
    insert into public.stock_repairs(organization_id,branch_id,stock_item_id,issue,status)
      values(v_org,v_sale.branch_id,v_old.id,'Retur pelanggan · '||btrim(_reason),'repair_needed');
  end if;

  if _mode='exchange' then
    update public.stock_items set status='sold',quantity=0,
      warranty_until=case when p.warranty_months>0 then (current_date+make_interval(months=>p.warranty_months))::date else null end
      from public.products p where public.stock_items.id=v_new.id and p.id=v_new.product_id;
    insert into public.stock_movements(organization_id,branch_id,product_id,stock_item_id,movement_type,quantity,reference,note,created_by)
      values(v_org,v_sale.branch_id,v_new.product_id,v_new.id,'sale',-1,v_return_number,
        'Unit pengganti nota '||v_sale.receipt_number||' untuk retur '||v_old.barcode,v_uid);
  end if;

  v_cash_delta := case when _mode='refund' then v_line.line_total else v_replacement_price-v_line.line_total end;
  if v_cash_delta<>0 then
    v_direction := case when v_cash_delta>0 and _mode='exchange' then 'income' else 'expense' end;
    v_category := case when _mode='refund' then 'Retur penjualan' else 'Selisih tukar barang' end;
    v_description := case when _mode='refund' then 'Refund nota '||v_sale.receipt_number||' · '||v_return_number
                          when v_cash_delta>0 then 'Tambahan pembayaran tukar nota '||v_sale.receipt_number||' · '||v_return_number
                          else 'Pengembalian selisih tukar nota '||v_sale.receipt_number||' · '||v_return_number end;
    insert into public.cash_transactions(organization_id,branch_id,direction,category,amount,description,source_type,source_id,customer_id,created_by)
      values(v_org,v_sale.branch_id,v_direction,v_category,abs(v_cash_delta),v_description,'sale_return',_request_id,v_sale.customer_id,v_uid);
  end if;
  return _request_id;
end;
$$;
revoke all on function private.process_sale_return(uuid,uuid,text,text,text,uuid,text) from public,anon,authenticated;
grant execute on function private.process_sale_return(uuid,uuid,text,text,text,uuid,text) to authenticated;

create function public.process_sale_return(
  _request_id uuid,_sale_item_id uuid,_mode text,_disposition text,_reason text,
  _replacement_stock_item_id uuid,_payment_method text
)
returns uuid language sql security invoker set search_path='' as $$
  select private.process_sale_return(_request_id,_sale_item_id,_mode,_disposition,_reason,_replacement_stock_item_id,_payment_method)
$$;
revoke all on function public.process_sale_return(uuid,uuid,text,text,text,uuid,text) from public,anon,authenticated;
grant execute on function public.process_sale_return(uuid,uuid,text,text,text,uuid,text) to authenticated;

notify pgrst,'reload schema';
commit;
