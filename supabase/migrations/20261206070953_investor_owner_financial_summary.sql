begin;

-- Add a distinct expense category for sales bonuses.
create or replace function private.add_manual_cash_transaction(_branch_id uuid,_direction text,_category text,_amount numeric,_description text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); v_org uuid; v_id uuid;
begin
  select organization_id into v_org from public.profiles where id=v_uid and role in ('owner','operator');
  if v_org is null or not private.can_operate_branch(_branch_id) then raise exception 'Tidak punya akses keuangan cabang ini.'; end if;
  if _direction not in ('income','expense') or _category not in ('Pemasukan lain','Operasional toko','Transportasi','Utilitas','Gaji','Bonus penjualan','Perbaikan','Lainnya') or _amount is null or _amount <= 0 then raise exception 'Jenis dan nominal transaksi tidak valid.'; end if;
  insert into public.cash_transactions(organization_id,branch_id,direction,category,amount,description,source_type,created_by)
  values(v_org,_branch_id,_direction,_category,_amount,coalesce(trim(_description),''),'manual',v_uid) returning id into v_id;
  return v_id;
end;
$$;

-- Return summary numbers only; investors cannot query raw return or commission rows.
create or replace function public.investor_owner_financial_summary(_organization_id uuid,_branch_id uuid,_month date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_uid uuid := (select auth.uid());
  v_user_org uuid;
  v_role text;
  v_profile_branch uuid;
  v_month date := date_trunc('month',_month::timestamp)::date;
  v_start timestamptz;
  v_end timestamptz;
begin
  if v_uid is null or _organization_id is null or _month is null then raise exception 'Sesi atau periode laporan tidak valid.'; end if;
  select p.organization_id,p.role,p.branch_id into v_user_org,v_role,v_profile_branch
    from public.profiles p where p.id=v_uid;
  if v_user_org is distinct from _organization_id then raise exception 'Tidak punya akses ke organisasi ini.'; end if;
  if v_role='owner' then
    if not private.is_owner(_organization_id) then raise exception 'Akses Pemilik tidak valid.'; end if;
    if _branch_id is not null and not exists(select 1 from public.branches b where b.id=_branch_id and b.organization_id=_organization_id) then
      raise exception 'Cabang laporan tidak ditemukan.';
    end if;
  elsif v_role='investor' then
    if _branch_id is null or v_profile_branch is distinct from _branch_id or not private.can_investor_read(_branch_id) then
      raise exception 'Investor hanya dapat melihat ringkasan cabang yang ditetapkan.';
    end if;
  else
    raise exception 'Laporan ringkas hanya tersedia untuk Pemilik dan Investor.';
  end if;
  v_start := v_month::timestamp at time zone 'Asia/Jakarta';
  v_end := (v_month + interval '1 month')::date::timestamp at time zone 'Asia/Jakarta';

  return (
    with repair_costs as (
      select r.stock_item_id,
        sum(coalesce(r.labor_cost,0)+coalesce((select sum(p.cost) from public.stock_repair_parts p where p.repair_id=r.id),0)) as cost
      from public.stock_repairs r where r.organization_id=_organization_id group by r.stock_item_id
    ),
    stock_regular as (
      select
        coalesce(sum(s.quantity),0) as units,
        coalesce(sum(s.quantity*coalesce(s.acquisition_cost,0))+sum(coalesce(rc.cost,0)),0) as cost,
        coalesce(sum(s.quantity*coalesce(s.acquisition_cost,0)),0) as purchase_cost,
        coalesce(sum(coalesce(rc.cost,0)),0) as repair_cost,
        coalesce(sum(s.quantity*(p.retail_price-case when p.is_public then p.catalog_discount else 0 end))
          filter(where s.status='available' and p.retail_price-case when p.is_public then p.catalog_discount else 0 end>0),0) as retail,
        coalesce(sum(s.quantity) filter(where s.status='available'),0) as ready_units,
        coalesce(sum(s.quantity) filter(where coalesce(s.acquisition_cost,0)<=0),0) as missing_cost,
        coalesce(sum(s.quantity) filter(where s.status='available' and coalesce(p.retail_price-case when p.is_public then p.catalog_discount else 0 end,0)<=0),0) as missing_price
      from public.stock_items s
      join public.products p on p.id=s.product_id and p.organization_id=_organization_id
      left join repair_costs rc on rc.stock_item_id=s.id
      where s.organization_id=_organization_id and s.quantity>0
        and s.status not in ('sold','used_for_service','withdrawn','transferred')
        and (_branch_id is null or s.branch_id=_branch_id)
    ),
    stock_transit as (
      select coalesce(sum(i.quantity),0) as units,
        coalesce(sum(i.quantity*coalesce(i.unit_cost,0))+sum(coalesce(rc.cost,0)),0) as cost,
        coalesce(sum(i.quantity*coalesce(i.unit_cost,0)),0) as purchase_cost,
        coalesce(sum(coalesce(rc.cost,0)),0) as repair_cost,
        coalesce(sum(i.quantity) filter(where coalesce(i.unit_cost,0)<=0),0) as missing_cost
      from public.stock_transfers t
      join public.stock_transfer_items i on i.transfer_id=t.id and i.organization_id=_organization_id
      left join repair_costs rc on rc.stock_item_id=i.source_stock_item_id
      where t.organization_id=_organization_id and t.status='in_transit'
        and (_branch_id is null or t.source_branch_id=_branch_id)
    ),
    sales_rows as (
      select s.id,s.total,
        coalesce(sum(si.quantity),0) as units,
        coalesce(sum(coalesce(nullif(st.acquisition_cost,0),p.cost_price,0)*si.quantity+coalesce(rc.cost,0)),0) as hpp,
        coalesce(max(sc.amount),0) as commission
      from public.sales s
      left join public.sale_items si on si.sale_id=s.id
      left join public.products p on p.id=si.product_id and p.organization_id=_organization_id
      left join public.stock_items st on st.id=si.stock_item_id
      left join repair_costs rc on rc.stock_item_id=st.id
      left join public.sale_commissions sc on sc.sale_id=s.id and sc.branch_id=s.branch_id
      where s.organization_id=_organization_id and s.created_at>=v_start and s.created_at<v_end
        and (_branch_id is null or s.branch_id=_branch_id)
      group by s.id,s.total
    ),
    sales_summary as (
      select coalesce(sum(total),0) as revenue,coalesce(sum(hpp),0) as hpp,
        coalesce(sum(units),0) as units,coalesce(sum(commission),0) as commissions
      from sales_rows
    ),
    return_summary as (
      select coalesce(sum(case when r.mode='refund' then -(r.original_amount-r.original_cost)
        else (r.replacement_price-r.original_amount)-case when r.disposition='not_sellable' then r.replacement_cost else r.replacement_cost-r.original_cost end end),0) as impact,
        count(*) as return_count
      from public.sale_returns r
      where r.organization_id=_organization_id and r.created_at>=v_start and r.created_at<v_end
        and (_branch_id is null or r.branch_id=_branch_id)
    ),
    cash_summary as (
      select
        coalesce(sum(c.amount) filter(where c.category='Gaji'),0) as salary,
        coalesce(sum(c.amount) filter(where c.category='Bonus penjualan'),0) as manual_bonus,
        coalesce(sum(c.amount) filter(where c.category not in ('Gaji','Bonus penjualan')),0) as other_expenses
      from public.cash_transactions c
      where c.organization_id=_organization_id and c.direction='expense'
        and c.created_at>=v_start and c.created_at<v_end
        and (_branch_id is null or c.branch_id=_branch_id)
        and coalesce(c.source_type,'') not in ('sale_return','sale_commission','stock_repair_external_part','stock_repair','stock_repair_labor')
        and c.category not in ('Pembayaran pembelian','Pembayaran hutang supplier','Pembelian laptop tunai','Pembelian sparepart internal')
    ),
    stock_summary as (
      select sr.units+st.units as units,sr.cost+st.cost as cost,sr.purchase_cost+st.purchase_cost as purchase_cost,
        sr.repair_cost+st.repair_cost as repair_cost,sr.retail as retail,sr.ready_units as ready_units,st.units as transit_units,
        sr.missing_cost+st.missing_cost as missing_cost,sr.missing_price as missing_price
      from stock_regular sr cross join stock_transit st
    )
    select jsonb_build_object(
      'month',v_month,
      'stock',jsonb_build_object('units',ss.units,'cost',ss.cost,'purchaseCost',ss.purchase_cost,'repairCost',ss.repair_cost,
        'retail',ss.retail,'readyUnits',ss.ready_units,'transitUnits',ss.transit_units,'missingCost',ss.missing_cost,'missingPrice',ss.missing_price),
      'revenue',sales.revenue,'hpp',sales.hpp,'soldUnits',sales.units,
      'returns',returns.return_count,'laptopProfit',sales.revenue-sales.hpp+returns.impact,
      'salary',cash.salary,'bonus',cash.manual_bonus+sales.commissions,'otherExpenses',cash.other_expenses,
      'netProfit',sales.revenue-sales.hpp+returns.impact-cash.salary-cash.manual_bonus-sales.commissions-cash.other_expenses
    )
    from stock_summary ss cross join sales_summary sales cross join return_summary returns cross join cash_summary cash
  );
end;
$$;

revoke all on function public.investor_owner_financial_summary(uuid,uuid,date) from public,anon,authenticated;
grant execute on function public.investor_owner_financial_summary(uuid,uuid,date) to authenticated;
notify pgrst,'reload schema';
commit;
