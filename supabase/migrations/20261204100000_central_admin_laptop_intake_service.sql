begin;

-- Admin Pusat now owns the complete incoming-laptop and stock-repair workflow.
-- Keep technician accounts for customer service; do not rewrite any existing
-- stock, repair, handover, or financial records in this migration.
create or replace function private.can_manage_stock_repair(_organization_id uuid,_branch_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.profiles p
    where p.id=(select auth.uid()) and p.organization_id=_organization_id
      and private.can_access_branch(_branch_id)
      and private.is_central_branch(_branch_id)
      and (
        (p.role='owner' and private.is_owner(_organization_id))
        or (p.role='central_admin' and p.branch_id=_branch_id and private.is_central_admin(_organization_id))
      )
  )
$$;
revoke all on function private.can_manage_stock_repair(uuid,uuid) from public,anon;
grant execute on function private.can_manage_stock_repair(uuid,uuid) to authenticated;

create or replace function private.start_stock_qc(_stock_item_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare s public.stock_items%rowtype;
begin
  select * into s from public.stock_items where id=_stock_item_id for update;
  if not found or not private.can_manage_stock_repair(s.organization_id,s.branch_id) then
    raise exception 'Pemeriksaan unit hanya untuk Pemilik/Admin Pusat di Cabang Pusat.';
  end if;
  if s.status<>'pending_qc' then raise exception 'Unit tidak berada dalam antrean pemeriksaan.'; end if;
  if s.qc_started_at is not null and (s.qc_at is null or s.qc_started_at>s.qc_at) then
    if s.qc_started_by is distinct from auth.uid() then raise exception 'Unit sedang diperiksa petugas lain.'; end if;
    return;
  end if;
  update public.stock_items set qc_started_at=clock_timestamp(),qc_started_by=auth.uid() where id=s.id;
end;
$$;

create or replace function private.decide_stock_qc(_stock_item_id uuid,_decision text,_notes text,_serial_number text default null,_supplier_barcode text default null)
returns void language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=(select auth.uid()); s public.stock_items%rowtype; v_repair_status text;
begin
  select * into s from public.stock_items where id=_stock_item_id for update;
  if not found or not private.can_manage_stock_repair(s.organization_id,s.branch_id) then
    raise exception 'Pemeriksaan unit hanya untuk Pemilik/Admin Pusat di Cabang Pusat.';
  end if;
  if s.status<>'pending_qc' then raise exception 'Unit ini tidak sedang menunggu pemeriksaan.'; end if;
  if _decision not in ('available','repair_needed','waiting_parts','not_sellable','scrap') then raise exception 'Keputusan pemeriksaan tidak valid.'; end if;
  if _decision='waiting_parts' and s.qc_stage='final' then raise exception 'Pemeriksaan akhir harus meluluskan unit, mengembalikannya ke servis, atau mengarantina.'; end if;
  update public.stock_items set status=_decision,qc_notes=coalesce(trim(_notes),''),qc_by=v_uid,qc_at=now(),
    serial_number=coalesce(nullif(trim(_serial_number),''),serial_number),
    supplier_barcode=coalesce(nullif(trim(_supplier_barcode),''),supplier_barcode)
    where id=s.id;
  if _decision in ('repair_needed','waiting_parts') then
    v_repair_status:=_decision;
    if s.qc_stage='final' then
      update public.stock_repairs set status=v_repair_status,issue=coalesce(nullif(trim(_notes),''),'Pemeriksaan lanjutan diperlukan.'),resolution='',technician_id=v_uid,updated_at=now()
        where stock_item_id=s.id and status='pending_final_qc';
    else
      insert into public.stock_repairs(organization_id,branch_id,stock_item_id,issue,status,technician_id)
        values(s.organization_id,s.branch_id,s.id,coalesce(nullif(trim(_notes),''),'Perlu perbaikan.'),v_repair_status,v_uid);
    end if;
  elsif s.qc_stage='final' then
    update public.stock_repairs set status=case when _decision='available' then 'completed' else 'not_sellable' end,
      resolution=coalesce(nullif(trim(_notes),''),resolution),technician_id=v_uid,updated_at=now()
      where stock_item_id=s.id and status='pending_final_qc';
  end if;
end;
$$;

create or replace function private.update_stock_repair(_repair_id uuid,_status text,_resolution text default '')
returns void language plpgsql security definer set search_path='' as $$
declare j public.stock_repairs%rowtype; s public.stock_items%rowtype;
begin
  select * into j from public.stock_repairs where id=_repair_id for update;
  if not found or not private.can_manage_stock_repair(j.organization_id,j.branch_id) then raise exception 'Akses servis stok ditolak.'; end if;
  select * into s from public.stock_items where id=j.stock_item_id for update;
  if not found or s.organization_id<>j.organization_id or s.branch_id<>j.branch_id
    or j.status not in ('repair_needed','repairing','waiting_parts')
    or s.status not in ('repair_needed','repairing','waiting_parts') then
    raise exception 'Pekerjaan sudah ditutup atau unit tidak dalam servis aktif.';
  end if;
  if _status not in ('repairing','waiting_parts','pending_final_qc') then raise exception 'Status servis tidak valid.'; end if;
  update public.stock_repairs set status=_status,resolution=btrim(coalesce(_resolution,'')),technician_id=auth.uid(),updated_at=now() where id=j.id;
  update public.stock_items set status=case when _status='pending_final_qc' then 'pending_qc' else _status end,
    qc_stage=case when _status='pending_final_qc' then 'final' else qc_stage end where id=s.id;
end;
$$;

create or replace function private.use_stock_repair_part(_repair_id uuid,_part_stock_item_id uuid,_quantity integer)
returns void language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=(select auth.uid()); j public.stock_repairs%rowtype; p public.stock_items%rowtype; v_name text;
begin
  select * into j from public.stock_repairs where id=_repair_id for update;
  if not found or not private.can_manage_stock_repair(j.organization_id,j.branch_id) then raise exception 'Akses pemakaian part servis ditolak.'; end if;
  if j.status not in ('repair_needed','repairing','waiting_parts') then raise exception 'Pekerjaan ini tidak menerima sparepart.'; end if;
  if _quantity is null or _quantity<1 or _quantity>500 then raise exception 'Jumlah sparepart tidak valid.'; end if;
  select * into p from public.stock_items where id=_part_stock_item_id and organization_id=j.organization_id and branch_id=j.branch_id and status='available' and quantity>=_quantity for update;
  if not found then raise exception 'Stok sparepart tidak cukup di Pusat.'; end if;
  select name into v_name from public.products where id=p.product_id and organization_id=j.organization_id and lower(category)<>'laptop';
  if not found or p.id=j.stock_item_id then raise exception 'Pilih sparepart tersedia, bukan unit laptop.'; end if;
  update public.stock_items set quantity=quantity-_quantity,status=case when quantity=_quantity then 'used_for_service' else status end where id=p.id;
  insert into public.stock_repair_parts(repair_id,stock_item_id,product_name,quantity,cost,created_by)
    values(j.id,p.id,v_name,_quantity,p.acquisition_cost*_quantity,v_uid);
  insert into public.stock_movements(organization_id,branch_id,product_id,stock_item_id,movement_type,quantity,reference,note,created_by)
    values(j.organization_id,j.branch_id,p.product_id,p.id,'service_use',-_quantity,'Repair '||j.id::text,'Sparepart untuk laptop '||j.stock_item_id::text,v_uid);
end;
$$;

create or replace function private.finish_stock_repair(_repair_id uuid,_resolution text,_labor_cost numeric default 0)
returns void language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=(select auth.uid()); j public.stock_repairs%rowtype;
begin
  select * into j from public.stock_repairs where id=_repair_id for update;
  if not found or not private.can_manage_stock_repair(j.organization_id,j.branch_id) then raise exception 'Akses penyelesaian servis ditolak.'; end if;
  if j.status<>'repairing' then raise exception 'Pekerjaan harus berstatus sedang diperbaiki.'; end if;
  if coalesce(_labor_cost,0)<0 or coalesce(_labor_cost,0)>1000000000 then raise exception 'Ongkos jasa tidak valid.'; end if;
  update public.stock_repairs set status='pending_final_qc',resolution=coalesce(trim(_resolution),''),labor_cost=labor_cost+coalesce(_labor_cost,0),technician_id=v_uid,updated_at=now() where id=j.id;
  update public.stock_items set status='pending_qc',qc_stage='final' where id=j.stock_item_id;
  if coalesce(_labor_cost,0)>0 then
    insert into public.cash_transactions(organization_id,branch_id,direction,category,amount,description,source_type,source_id,created_by)
      values(j.organization_id,j.branch_id,'expense','Biaya repair stok',_labor_cost,'Ongkos perbaikan laptop '||left(j.stock_item_id::text,8),'stock_repair',j.id,v_uid);
  end if;
end;
$$;

create or replace function private.take_qc_sparepart(_request_id uuid,_repair_id uuid,_stock_id uuid,_quantity integer)
returns uuid language plpgsql security definer set search_path='' as $$
declare j public.stock_repairs%rowtype; s public.stock_items%rowtype; old_part public.stock_repair_parts%rowtype; v_name text;
begin
  select * into j from public.stock_repairs where id=_repair_id for update;
  if not found or not private.can_manage_stock_repair(j.organization_id,j.branch_id) then raise exception 'Akses sparepart servis ditolak.'; end if;
  if _request_id is null or _quantity is null or _quantity not between 1 and 500 then raise exception 'Permintaan sparepart tidak valid.'; end if;
  select * into old_part from public.stock_repair_parts where id=_request_id;
  if found then
    if old_part.repair_id=j.id and old_part.stock_item_id=_stock_id and old_part.quantity=_quantity then return old_part.id; end if;
    raise exception 'Kode permintaan sparepart sudah digunakan.';
  end if;
  if j.status not in ('waiting_parts','repair_needed','repairing') or not exists(select 1 from public.stock_items u where u.id=j.stock_item_id and u.organization_id=j.organization_id and u.branch_id=j.branch_id and u.status in ('waiting_parts','repair_needed','repairing')) then
    raise exception 'Unit tidak menerima sparepart pada status ini.';
  end if;
  select * into s from public.stock_items where id=_stock_id and organization_id=j.organization_id and branch_id=j.branch_id and status='available' and quantity>=_quantity for update;
  if not found then raise exception 'Stok sparepart berubah atau tidak cukup. Muat ulang pilihan.'; end if;
  select name into v_name from public.products where id=s.product_id and organization_id=j.organization_id and lower(category)<>'laptop';
  if not found or s.id=j.stock_item_id then raise exception 'Pilih stok sparepart Pusat, bukan unit laptop.'; end if;
  insert into public.stock_repair_parts(id,repair_id,stock_item_id,product_name,quantity,cost,created_by)
    values(_request_id,j.id,s.id,v_name,_quantity,s.acquisition_cost*_quantity,auth.uid());
  update public.stock_items set quantity=quantity-_quantity,status=case when quantity=_quantity then 'used_for_service' else status end where id=s.id;
  insert into public.stock_movements(organization_id,branch_id,product_id,stock_item_id,movement_type,quantity,reference,note,created_by)
    values(j.organization_id,j.branch_id,s.product_id,s.id,'service_use',-_quantity,'QC part '||_request_id::text,'Sparepart untuk laptop '||j.stock_item_id::text,auth.uid());
  return _request_id;
end;
$$;

create or replace function private.record_qc_repair_labor(_request_id uuid,_repair_id uuid,_labor_cost numeric)
returns void language plpgsql security definer set search_path='' as $$
declare j public.stock_repairs%rowtype; p public.stock_repair_parts%rowtype; s public.stock_items%rowtype;
begin
  if _labor_cost is null or _labor_cost not between 0 and 1000000000 then raise exception 'Ongkos jasa tidak valid.'; end if;
  select * into j from public.stock_repairs where id=_repair_id for update;
  if not found or not private.can_manage_stock_repair(j.organization_id,j.branch_id) then raise exception 'Akses pencatatan ongkos jasa ditolak.'; end if;
  select * into p from public.stock_repair_parts where id=_request_id and repair_id=j.id for update;
  if not found then raise exception 'Sparepart belum berhasil dicatat.'; end if;
  if p.labor_recorded_at is not null then
    if p.labor_cost=_labor_cost then return; end if;
    raise exception 'Ongkos jasa untuk sparepart ini sudah tercatat dengan nominal berbeda.';
  end if;
  if j.status not in ('repair_needed','repairing','waiting_parts') then raise exception 'Repair ini sudah ditutup dan tidak menerima ongkos jasa baru.'; end if;
  select * into s from public.stock_items where id=j.stock_item_id for update;
  if not found or s.status not in ('repair_needed','repairing','waiting_parts') then raise exception 'Status laptop tidak lagi dalam tahap repair.'; end if;
  update public.stock_repair_parts set labor_cost=_labor_cost,labor_recorded_at=now() where id=p.id;
  update public.stock_repairs set status='repairing',labor_cost=labor_cost+_labor_cost,technician_id=auth.uid(),updated_at=now() where id=j.id;
  update public.stock_items set status='repairing' where id=s.id;
  if _labor_cost>0 then
    insert into public.cash_transactions(organization_id,branch_id,direction,category,amount,description,source_type,source_id,created_by)
      values(j.organization_id,j.branch_id,'expense','Biaya repair stok',_labor_cost,'Ongkos pemasangan sparepart '||p.product_name||' pada laptop '||left(j.stock_item_id::text,8),'stock_repair_labor',p.id,auth.uid());
  end if;
end;
$$;

create or replace function private.record_external_repair_part(_id uuid,_repair uuid,_name text,_quantity integer,_unit_cost numeric,_supplier text,_date date,_invoice text,_paid boolean)
returns void language plpgsql security definer set search_path='' as $$
declare j public.stock_repairs%rowtype; p public.stock_repair_parts%rowtype;
begin
  select * into j from public.stock_repairs where id=_repair for update;
  if not found or not private.can_manage_stock_repair(j.organization_id,j.branch_id) then raise exception 'Akses servis stok ditolak.'; end if;
  select * into p from public.stock_repair_parts where id=_id and repair_id=j.id and stock_item_id is null for update;
  if not found then
    if j.status not in ('repair_needed','repairing','waiting_parts') then raise exception 'Repair tidak menerima sparepart baru.'; end if;
    if nullif(btrim(_name),'') is null or nullif(btrim(_supplier),'') is null or _date is null
      or _quantity is null or _quantity not between 1 and 500 or _unit_cost is null or _unit_cost not between 0.01 and 1000000000 then
      raise exception 'Lengkapi nama, jumlah, harga, supplier, dan tanggal pembelian sparepart.';
    end if;
    insert into public.stock_repair_parts(id,repair_id,product_name,quantity,cost,created_by,external_supplier,purchased_on,invoice_number)
      values(_id,j.id,left(btrim(_name),200),_quantity,round(_unit_cost*_quantity,2),auth.uid(),left(btrim(_supplier),160),_date,left(coalesce(_invoice,''),100)) returning * into p;
  end if;
  if _paid and p.paid_at is null then
    insert into public.cash_transactions(organization_id,branch_id,direction,category,amount,description,source_type,source_id,created_by)
      values(j.organization_id,j.branch_id,'expense','Sparepart repair luar',p.cost,p.product_name||' · '||p.external_supplier,'stock_repair_external_part',p.id,auth.uid());
    update public.stock_repair_parts set paid_at=now() where id=p.id;
  end if;
end;
$$;

create or replace function private.complete_qc_repair(_repair_id uuid,_resolution text,_labor_cost numeric,_final_check boolean)
returns void language plpgsql security definer set search_path='' as $$
declare j public.stock_repairs%rowtype; s public.stock_items%rowtype;
begin
  select * into j from public.stock_repairs where id=_repair_id for update;
  if not found or not private.can_manage_stock_repair(j.organization_id,j.branch_id) then raise exception 'Akses penyelesaian servis ditolak.'; end if;
  if _final_check is distinct from true or length(btrim(coalesce(_resolution,''))) not between 5 and 2000
    or _labor_cost is null or _labor_cost not between 0 and 1000000000 then raise exception 'Isi hasil perbaikan dan konfirmasi uji fungsi akhir.'; end if;
  select * into s from public.stock_items where id=j.stock_item_id for update;
  if not found or s.organization_id<>j.organization_id or s.branch_id<>j.branch_id then raise exception 'Lokasi unit berubah.'; end if;
  if j.status='completed' then return; end if;
  if j.status not in ('waiting_parts','repair_needed','repairing') or s.status not in ('waiting_parts','repair_needed','repairing') then raise exception 'Unit tidak berada pada tahap servis aktif.'; end if;
  if j.status='waiting_parts' and not exists(select 1 from public.stock_repair_parts where repair_id=j.id) then raise exception 'Catat sparepart yang dipasang sebelum menyelesaikan unit menunggu sparepart.'; end if;
  if j.status<>'repairing' then perform private.update_stock_repair(j.id,'repairing',_resolution); end if;
  perform private.finish_stock_repair(j.id,_resolution,_labor_cost);
  perform private.decide_stock_qc(s.id,'available',_resolution,null,null);
end;
$$;

create or replace function private.scrap_qc_unit(_unit_id uuid,_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare s public.stock_items%rowtype;
begin
  select * into s from public.stock_items where id=_unit_id for update;
  if not found or not private.can_manage_stock_repair(s.organization_id,s.branch_id) then raise exception 'Akses scrap ditolak.'; end if;
  if length(btrim(coalesce(_reason,''))) not between 5 and 2000 then raise exception 'Isi alasan scrap, minimal 5 karakter.'; end if;
  if s.status='scrap' then return; end if;
  if s.status not in ('pending_qc','waiting_parts','repair_needed','repairing','not_sellable') then raise exception 'Unit pada status ini tidak dapat dipindahkan ke scrap.'; end if;
  perform 1 from public.stock_repairs where stock_item_id=s.id order by id for update;
  update public.stock_repairs set status='not_sellable',resolution=btrim(_reason),technician_id=auth.uid(),updated_at=now()
    where stock_item_id=s.id and status in ('repair_needed','repairing','waiting_parts','pending_final_qc');
  update public.stock_items set status='scrap',qc_notes=btrim(_reason),qc_by=auth.uid(),qc_at=now() where id=s.id;
end;
$$;

-- New Admin Pusat decisions go directly to ready stock after verification.
-- Existing rows waiting on the old physical-handover flow are left untouched
-- and can be checked from the same incoming-unit list in the app.
create or replace function private.require_qc_physical_handover()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.status='pending_qc' and new.status='available' then
    if new.qc_at is null or new.qc_by is null then raise exception 'Hasil pemeriksaan belum lengkap.'; end if;
    if private.can_manage_stock_repair(new.organization_id,new.branch_id) then return new; end if;
    new.status:='awaiting_qc_handover';
  elsif old.status='awaiting_qc_handover' and new.status='available' then
    if not exists(select 1 from public.qc_handovers h where h.stock_item_id=new.id and h.qc_at=new.qc_at and h.accepted_by=auth.uid()) then
      raise exception 'Unit lama harus dicatat setelah Admin Pusat melakukan cek akhir.';
    end if;
  end if;
  return new;
end;
$$;

notify pgrst,'reload schema';
commit;
