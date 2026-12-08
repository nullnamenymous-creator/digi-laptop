create or replace function private.can_manage_customer_service_branch(_branch_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.can_operate_branch(_branch_id)
      or private.can_administer_active_branch(_branch_id)
$$;
revoke all on function private.can_manage_customer_service_branch(uuid) from public, anon;
grant execute on function private.can_manage_customer_service_branch(uuid) to authenticated;

drop policy if exists services_add_branch on public.service_tickets;
create policy services_add_branch on public.service_tickets
for insert to authenticated
with check (
  private.can_manage_customer_service_branch(branch_id)
  and private.is_org_member(organization_id)
  and (
    assigned_technician_id is null
    or exists (
      select 1 from public.profiles p
      where p.id = service_tickets.assigned_technician_id
        and p.organization_id = service_tickets.organization_id
        and p.branch_id = service_tickets.branch_id
        and p.role = 'technician'
    )
  )
);

drop policy if exists services_update_branch on public.service_tickets;
create policy services_update_branch on public.service_tickets
for update to authenticated
using (private.can_manage_customer_service_branch(branch_id))
with check (private.can_manage_customer_service_branch(branch_id));

drop policy if exists service_evidence_upload_member on storage.objects;
create policy service_evidence_upload_member on storage.objects
for insert to authenticated
with check (
  bucket_id = 'service-evidence'
  and exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and (storage.foldername(name))[1] = p.organization_id::text
      and private.can_manage_customer_service_branch(((storage.foldername(name))[2])::uuid)
  )
);

drop policy if exists service_evidence_read_member on storage.objects;
create policy service_evidence_read_member on storage.objects
for select to authenticated
using (
  bucket_id = 'service-evidence'
  and (storage.foldername(name))[1] = (
    select p.organization_id::text from public.profiles p where p.id = (select auth.uid())
  )
  and (
    private.can_manage_customer_service_branch(((storage.foldername(name))[2])::uuid)
    or (
      (storage.foldername(name))[2] = (
        select p.branch_id::text from public.profiles p where p.id = (select auth.uid())
      )
      and private.can_work_service_ticket(((storage.foldername(name))[3])::uuid)
    )
  )
);

drop policy if exists service_evidence_update_member on storage.objects;
create policy service_evidence_update_member on storage.objects
for update to authenticated
using (
  bucket_id = 'service-evidence'
  and exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and (storage.foldername(name))[1] = p.organization_id::text
      and private.can_manage_customer_service_branch(((storage.foldername(name))[2])::uuid)
  )
)
with check (
  bucket_id = 'service-evidence'
  and exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and (storage.foldername(name))[1] = p.organization_id::text
      and private.can_manage_customer_service_branch(((storage.foldername(name))[2])::uuid)
  )
);

create or replace function private.create_customer_service_ticket(
  _ticket_id uuid,
  _branch_id uuid,
  _ticket_number text,
  _customer_id uuid,
  _customer_name text,
  _customer_phone text,
  _device_name text,
  _serial_number text,
  _complaint text,
  _estimated_cost numeric,
  _assigned_technician_id uuid,
  _intake_photo_path text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_org uuid;
  v_role text;
  v_branch_org uuid;
  v_branch_name text;
  v_ticket_number text;
  v_ticket_prefix text;
  v_branch_code text;
  v_customer_initials text;
  v_customer_name text;
  v_customer_phone text;
  v_customer_id uuid := _customer_id;
  v_name_parts text[];
  v_ticket_suffix integer := 1;
begin
  select organization_id, role into v_org, v_role
  from public.profiles where id = v_uid;

  if v_org is null or v_role not in ('owner','operator','central_admin') then
    raise exception 'Hanya Pemilik, Admin Pusat, atau Kasir yang dapat menerima servis pelanggan.';
  end if;

  select b.organization_id, b.name into v_branch_org, v_branch_name
  from public.branches b
  where b.id = _branch_id and b.is_active
  for update;

  if v_branch_org is null or v_branch_org <> v_org
     or not private.can_manage_customer_service_branch(_branch_id) then
    raise exception 'Cabang tidak aktif atau akun ini tidak bisa mengelola servis di cabang tersebut.';
  end if;

  if _ticket_id is null then
    raise exception 'ID tiket servis tidak valid.';
  end if;
  if nullif(btrim(coalesce(_device_name,'')), '') is null
     or nullif(btrim(coalesce(_complaint,'')), '') is null then
    raise exception 'Unit dan keluhan pelanggan wajib diisi.';
  end if;
  if _estimated_cost is null or _estimated_cost < 0 then
    raise exception 'Estimasi biaya servis tidak valid.';
  end if;
  if _intake_photo_path !~ ('^' || v_org::text || '/' || _branch_id::text || '/' || _ticket_id::text || '/intake[.]jpg$') then
    raise exception 'Lokasi foto kondisi awal tidak sesuai tiket.';
  end if;
  if _assigned_technician_id is not null and not exists (
    select 1 from public.profiles p
    where p.id = _assigned_technician_id
      and p.organization_id = v_org and p.branch_id = _branch_id and p.role = 'technician'
  ) then
    raise exception 'Petugas lama harus berasal dari cabang tiket ini.';
  end if;

  if v_customer_id is null then
    v_customer_name := left(btrim(coalesce(_customer_name,'')), 160);
    v_customer_phone := left(btrim(coalesce(_customer_phone,'')), 40);
    if v_customer_name = '' then raise exception 'Nama pelanggan wajib diisi.'; end if;
    insert into public.customers(organization_id, name, phone, customer_type)
    values(v_org, v_customer_name, v_customer_phone, 'end_user')
    returning id into v_customer_id;
  else
    select c.name, c.phone into v_customer_name, v_customer_phone
    from public.customers c where c.id = v_customer_id and c.organization_id = v_org;
    if not found then raise exception 'Pelanggan tidak ditemukan di data toko.'; end if;
  end if;

  v_branch_code := case
    when upper(v_branch_name) like '%CEWENG%' then 'CW'
    when upper(v_branch_name) like '%CUKIR%' then 'CK'
    when upper(v_branch_name) like '%TAMBAKBERAS%' then 'TB'
    when upper(v_branch_name) like '%PUSAT%' then 'PS'
    else left(regexp_replace(upper(v_branch_name), '[^A-Z0-9]', '', 'g'), 2)
  end;
  if coalesce(v_branch_code, '') = '' then v_branch_code := 'CB'; end if;

  v_name_parts := string_to_array(
    trim(regexp_replace(regexp_replace(upper(coalesce(v_customer_name,'')), '[^[:alnum:] ]', '', 'g'), '[[:space:]]+', ' ', 'g')),
    ' '
  );
  if coalesce(array_length(v_name_parts, 1), 0) > 1 then
    v_customer_initials := left(v_name_parts[1], 1) || left(v_name_parts[2], 1);
  else
    v_customer_initials := left(coalesce(v_name_parts[1], 'XX'), 2);
  end if;
  v_customer_initials := left(regexp_replace(v_customer_initials, '[^A-Z0-9]', '', 'g'), 2);
  if v_customer_initials = '' then v_customer_initials := 'XX'; end if;

  v_ticket_prefix := v_branch_code || '-' || to_char(now() at time zone 'Asia/Jakarta', 'DDMMYY') || '-' || v_customer_initials;
  perform pg_advisory_xact_lock(hashtextextended(v_org::text || ':' || v_ticket_prefix, 0));
  v_ticket_number := v_ticket_prefix;
  while exists (
    select 1 from public.service_tickets t
    where t.organization_id = v_org and t.ticket_number = v_ticket_number
  ) loop
    v_ticket_suffix := v_ticket_suffix + 1;
    v_ticket_number := v_ticket_prefix || '-' || lpad(v_ticket_suffix::text, 2, '0');
  end loop;

  insert into public.service_tickets(
    id, organization_id, branch_id, ticket_number, customer_id, customer_name, customer_phone,
    device_name, serial_number, complaint, estimated_cost, assigned_technician_id,
    technician_name, created_by, intake_photo_path
  )
  values(
    _ticket_id, v_org, _branch_id, v_ticket_number, v_customer_id,
    v_customer_name, v_customer_phone, left(btrim(_device_name), 160),
    left(btrim(coalesce(_serial_number,'')), 120), left(btrim(_complaint), 4000),
    _estimated_cost, _assigned_technician_id,
    coalesce((select p.full_name from public.profiles p where p.id = _assigned_technician_id), ''),
    v_uid, _intake_photo_path
  );
  return _ticket_id;
end;
$$;
revoke all on function private.create_customer_service_ticket(uuid,uuid,text,uuid,text,text,text,text,text,numeric,uuid,text) from public, anon, authenticated;
grant execute on function private.create_customer_service_ticket(uuid,uuid,text,uuid,text,text,text,text,text,numeric,uuid,text) to authenticated;

create or replace function private.update_customer_service(
  _ticket_id uuid,
  _status text,
  _technician_note text,
  _estimated_cost numeric
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role text;
  v_org uuid;
  v_full_name text;
  v_ticket public.service_tickets%rowtype;
begin
  select organization_id, role, full_name into v_org, v_role, v_full_name
  from public.profiles where id = v_uid;
  if v_role is null then raise exception 'Akun tidak ditemukan.'; end if;

  select * into v_ticket from public.service_tickets
  where id = _ticket_id for update;
  if not found or v_ticket.organization_id <> v_org then
    raise exception 'Tiket servis tidak ditemukan.';
  end if;
  if _estimated_cost is null or _estimated_cost < 0 then
    raise exception 'Estimasi biaya tidak valid.';
  end if;

  if v_role = 'technician' then
    if not private.can_work_service_ticket(_ticket_id) then
      raise exception 'Tiket ini bukan antrean teknisi cabang.';
    end if;
    if _status not in ('diagnosing','waiting_approval','waiting_parts','repairing','ready') then
      raise exception 'Status ini tidak dapat dipilih pada tiket teknisi.';
    end if;
    if v_ticket.status in ('handed_over','cancelled') then
      raise exception 'Tiket yang sudah ditutup tidak dapat diubah.';
    end if;
    if (v_ticket.status = 'received' and _status <> 'diagnosing')
      or (v_ticket.status = 'diagnosing' and _status not in ('waiting_approval','waiting_parts','repairing'))
      or (v_ticket.status = 'waiting_approval' and _status not in ('waiting_parts','repairing'))
      or (v_ticket.status = 'waiting_parts' and _status <> 'repairing')
      or (v_ticket.status = 'repairing' and _status not in ('waiting_parts','ready'))
      or (v_ticket.status = 'ready' and _status <> 'repairing') then
      raise exception 'Urutan status pekerjaan tidak sesuai. Periksa status tiket saat ini.';
    end if;
    update public.service_tickets
    set status = _status,
        assigned_technician_id = coalesce(assigned_technician_id, v_uid),
        technician_name = v_full_name,
        technician_note = left(btrim(coalesce(_technician_note,'')), 4000),
        estimated_cost = _estimated_cost,
        updated_at = now()
    where id = _ticket_id;
  elsif v_role in ('owner','operator','central_admin') then
    if not private.can_manage_customer_service_branch(v_ticket.branch_id) then
      raise exception 'Tiket servis tidak ditemukan untuk cabang ini.';
    end if;
    if _status = 'cancelled' then
      if v_ticket.status in ('handed_over','cancelled','ready') then
        raise exception 'Tiket yang sudah siap atau selesai tidak dapat dibatalkan.';
      end if;
      if exists (select 1 from public.service_parts where ticket_id = _ticket_id) then
        raise exception 'Tiket dengan sparepart terpakai tidak dapat dibatalkan.';
      end if;
      update public.service_tickets set status = 'cancelled', updated_at = now()
      where id = _ticket_id;
    else
      if _status not in ('diagnosing','waiting_approval','waiting_parts','repairing','ready') then
        raise exception 'Pilih status servis yang tersedia.';
      end if;
      if v_ticket.status in ('handed_over','cancelled') then
        raise exception 'Tiket yang sudah diserahkan atau dibatalkan tidak dapat diubah.';
      end if;
      update public.service_tickets
      set status = _status,
          technician_note = left(btrim(coalesce(_technician_note,'')), 4000),
          estimated_cost = _estimated_cost,
          updated_at = now()
      where id = _ticket_id;
    end if;
  else
    raise exception 'Role ini tidak dapat mengelola tiket servis pelanggan.';
  end if;
end;
$$;
revoke all on function private.update_customer_service(uuid,text,text,numeric) from public, anon, authenticated;
grant execute on function private.update_customer_service(uuid,text,text,numeric) to authenticated;

create or replace function private.use_service_part(_ticket_id uuid, _stock_item_id uuid, _quantity integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket public.service_tickets%rowtype;
  v_stock public.stock_items%rowtype;
  v_uid uuid := (select auth.uid());
  v_role text;
  v_user_org uuid;
begin
  select role, organization_id into v_role, v_user_org from public.profiles where id = v_uid;
  select * into v_ticket from public.service_tickets where id = _ticket_id for update;
  if not found or v_ticket.organization_id <> v_user_org then
    raise exception 'Tiket servis tidak ditemukan.';
  end if;

  if v_role in ('owner','operator','central_admin') then
    if not private.can_manage_customer_service_branch(v_ticket.branch_id) then
      raise exception 'Tiket servis tidak ditemukan untuk cabang ini.';
    end if;
  elsif v_role = 'technician' then
    if not private.can_work_service_ticket(_ticket_id) then
      raise exception 'Tiket ini bukan antrean teknisi yang ditugaskan.';
    end if;
  else
    raise exception 'Role ini tidak dapat memakai sparepart servis.';
  end if;
  if v_ticket.status <> 'repairing' then
    raise exception 'Ubah status servis menjadi Sedang dikerjakan sebelum memakai sparepart.';
  end if;
  if _quantity is null or _quantity < 1 then raise exception 'Jumlah sparepart tidak valid.'; end if;

  select * into v_stock from public.stock_items
  where id = _stock_item_id and branch_id = v_ticket.branch_id
    and status = 'available' and quantity >= _quantity for update;
  if not found then raise exception 'Stok sparepart tidak cukup di cabang tiket.'; end if;

  update public.stock_items
  set quantity = quantity - _quantity,
      status = case when quantity - _quantity = 0 then 'used_for_service' else status end
  where id = v_stock.id;
  insert into public.service_parts(organization_id, ticket_id, stock_item_id, product_name, quantity, cost, created_by)
  select v_ticket.organization_id, _ticket_id, v_stock.id, p.name, _quantity,
         v_stock.acquisition_cost * _quantity, v_uid
  from public.products p where p.id = v_stock.product_id;
  insert into public.stock_movements(organization_id, branch_id, product_id, stock_item_id, movement_type, quantity, reference, created_by)
  values(v_ticket.organization_id, v_ticket.branch_id, v_stock.product_id, v_stock.id, 'service_use', -_quantity, v_ticket.ticket_number, v_uid);
  update public.service_tickets set updated_at = now() where id = _ticket_id;
end;
$$;
revoke all on function private.use_service_part(uuid,uuid,integer) from public, anon, authenticated;
grant execute on function private.use_service_part(uuid,uuid,integer) to authenticated;

create or replace function private.require_operator_for_service_part()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_branch_id uuid; v_org_id uuid;
begin
  select branch_id, organization_id into v_branch_id, v_org_id
  from public.service_tickets where id = new.ticket_id;
  if v_branch_id is null or v_org_id <> new.organization_id
     or not private.can_manage_customer_service_branch(v_branch_id) then
    raise exception 'Hanya Pemilik, Admin Pusat, atau Kasir cabang yang dapat mencatat sparepart servis.';
  end if;
  return new;
end;
$$;
revoke all on function private.require_operator_for_service_part() from public, anon, authenticated;
drop trigger if exists require_operator_for_service_part on public.service_parts;
create trigger require_operator_for_service_part
before insert on public.service_parts
for each row execute function private.require_operator_for_service_part();

create or replace function private.complete_service_handover(
  _ticket_id uuid,
  _final_cost numeric,
  _paid_amount numeric,
  _due_date date,
  _handover_photo_path text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_user_org uuid;
  v_org uuid;
  v_branch uuid;
  v_number text;
  v_customer text;
  v_status text;
begin
  select organization_id into v_user_org from public.profiles where id = v_uid;
  select organization_id, branch_id, ticket_number, customer_name, status
  into v_org, v_branch, v_number, v_customer, v_status
  from public.service_tickets where id = _ticket_id for update;

  if v_org is null or v_org <> v_user_org
     or not private.can_manage_customer_service_branch(v_branch) then
    raise exception 'Tiket servis tidak ditemukan untuk cabang ini.';
  end if;
  if v_status <> 'ready' then
    raise exception 'Tandai servis Siap diambil sebelum melakukan serah terima.';
  end if;
  if _final_cost is null or _final_cost < 0 or _paid_amount is null or _paid_amount < 0 or _paid_amount > _final_cost then
    raise exception 'Biaya dan pembayaran servis tidak valid.';
  end if;
  if _paid_amount < _final_cost and _due_date is null then
    raise exception 'Tanggal jatuh tempo wajib untuk piutang servis.';
  end if;
  if _handover_photo_path is null
     or _handover_photo_path !~ ('^' || v_org::text || '/' || v_branch::text || '/' || _ticket_id::text || '/handover(-[0-9a-f-]{36})?[.]jpg$') then
    raise exception 'Lokasi foto serah terima tidak sesuai tiket.';
  end if;
  if not exists (
    select 1 from storage.objects
    where bucket_id = 'service-evidence' and name = _handover_photo_path
  ) then
    raise exception 'Unggah foto bukti penyerahan sebelum menyimpan.';
  end if;

  update public.service_tickets
  set status = 'handed_over', final_cost = _final_cost, paid_amount = _paid_amount,
      due_date = case when _paid_amount < _final_cost then _due_date else null end,
      handover_photo_path = _handover_photo_path, handed_over_at = now(), updated_at = now()
  where id = _ticket_id;
  if _paid_amount > 0 then
    insert into public.cash_transactions(organization_id, branch_id, direction, category, amount, description, source_type, source_id, created_by)
    values(v_org, v_branch, 'income', 'Penerimaan servis', _paid_amount,
      'Pembayaran servis ' || v_number || ' · ' || v_customer, 'service_ticket', _ticket_id, v_uid);
  end if;
end;
$$;
revoke all on function private.complete_service_handover(uuid,numeric,numeric,date,text) from public, anon, authenticated;
grant execute on function private.complete_service_handover(uuid,numeric,numeric,date,text) to authenticated;
