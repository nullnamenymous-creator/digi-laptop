begin;

create table if not exists public.employees (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  branch_id uuid not null references public.branches(id),
  full_name text not null check (char_length(btrim(full_name)) between 1 and 120),
  address text not null default '' check (char_length(address) <= 500),
  phone text not null default '' check (char_length(phone) <= 30),
  base_salary numeric(14,2) not null default 0 check (base_salary >= 0),
  bonus_amount numeric(14,2) not null default 0 check (bonus_amount >= 0),
  is_active boolean not null default true,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint employees_org_branch_name_unique unique (organization_id, branch_id, full_name)
);

create index if not exists employees_org_branch_active_idx
  on public.employees (organization_id, branch_id, is_active, full_name);

alter table public.employees enable row level security;
grant select, insert, update on public.employees to authenticated;

drop policy if exists employees_owner_select on public.employees;
create policy employees_owner_select on public.employees
  for select to authenticated
  using (private.is_owner(organization_id));

drop policy if exists employees_owner_insert on public.employees;
create policy employees_owner_insert on public.employees
  for insert to authenticated
  with check (
    private.is_owner(organization_id)
    and exists (
      select 1 from public.branches b
      where b.id = employees.branch_id and b.organization_id = employees.organization_id
    )
  );

drop policy if exists employees_owner_update on public.employees;
create policy employees_owner_update on public.employees
  for update to authenticated
  using (private.is_owner(organization_id))
  with check (
    private.is_owner(organization_id)
    and exists (
      select 1 from public.branches b
      where b.id = employees.branch_id and b.organization_id = employees.organization_id
    )
  );

alter table public.cash_transactions
  add column if not exists employee_id uuid references public.employees(id) on delete restrict;

create index if not exists cash_transactions_employee_id_idx
  on public.cash_transactions (employee_id)
  where employee_id is not null;

create or replace function private.add_manual_cash_transaction(
  _branch_id uuid,
  _direction text,
  _category text,
  _amount numeric,
  _description text,
  _employee_id uuid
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
  v_id uuid;
  v_employee_name text;
  v_description text;
begin
  select organization_id, role into v_org, v_role
  from public.profiles
  where id = v_uid and role in ('owner', 'operator');

  if v_org is null or not private.can_operate_branch(_branch_id) then
    raise exception 'Tidak punya akses keuangan cabang ini.';
  end if;
  if _direction is null or _direction not in ('income', 'expense')
    or _category not in ('Pemasukan lain', 'Operasional toko', 'Transportasi', 'Utilitas', 'Gaji', 'Bonus penjualan', 'Perbaikan', 'Lainnya')
    or _amount is null or _amount <= 0 then
    raise exception 'Jenis dan nominal transaksi tidak valid.';
  end if;
  if _direction = 'expense' and v_role <> 'owner' then
    raise exception 'Input pengeluaran hanya bisa dilakukan role Pemilik.';
  end if;

  if _direction = 'expense' and _category in ('Gaji', 'Bonus penjualan') then
    if _employee_id is null then
      raise exception 'Pilih karyawan untuk pembayaran gaji atau bonus.';
    end if;
    select full_name into v_employee_name
    from public.employees
    where id = _employee_id
      and organization_id = v_org
      and branch_id = _branch_id
      and is_active;
    if not found then
      raise exception 'Data karyawan tidak aktif atau bukan dari cabang yang dipilih.';
    end if;
  elsif _employee_id is not null then
    raise exception 'Karyawan hanya dipilih untuk kategori Gaji atau Bonus penjualan.';
  end if;

  v_description := coalesce(nullif(trim(_description), ''), _category);
  if v_employee_name is not null then
    v_description := concat_ws(' · ', v_description, v_employee_name);
  end if;

  insert into public.cash_transactions(
    organization_id, branch_id, direction, category, amount, description, source_type, created_by, employee_id
  ) values (
    v_org, _branch_id, _direction, _category, _amount, v_description, 'manual', v_uid, _employee_id
  ) returning id into v_id;

  return v_id;
end;
$$;

revoke all on function private.add_manual_cash_transaction(uuid,text,text,numeric,text,uuid) from public, anon;
grant execute on function private.add_manual_cash_transaction(uuid,text,text,numeric,text,uuid) to authenticated;

create or replace function public.add_manual_cash_transaction(
  _branch_id uuid,
  _direction text,
  _category text,
  _amount numeric,
  _description text,
  _employee_id uuid
)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  select private.add_manual_cash_transaction(_branch_id, _direction, _category, _amount, _description, _employee_id)
$$;

revoke all on function public.add_manual_cash_transaction(uuid,text,text,numeric,text,uuid) from public, anon;
grant execute on function public.add_manual_cash_transaction(uuid,text,text,numeric,text,uuid) to authenticated;

-- Keep older application clients working for non-payroll transactions. The
-- database rejects payroll entries through this legacy signature until the
-- client supplies a linked employee id.
create or replace function private.add_manual_cash_transaction(
  _branch_id uuid,
  _direction text,
  _category text,
  _amount numeric,
  _description text
)
returns uuid
language sql
security definer
set search_path = ''
as $$
  select private.add_manual_cash_transaction(_branch_id, _direction, _category, _amount, _description, null::uuid)
$$;

revoke all on function private.add_manual_cash_transaction(uuid,text,text,numeric,text) from public, anon;
grant execute on function private.add_manual_cash_transaction(uuid,text,text,numeric,text) to authenticated;

create or replace function public.add_manual_cash_transaction(
  _branch_id uuid,
  _direction text,
  _category text,
  _amount numeric,
  _description text
)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  select private.add_manual_cash_transaction(_branch_id, _direction, _category, _amount, _description)
$$;

revoke all on function public.add_manual_cash_transaction(uuid,text,text,numeric,text) from public, anon;
grant execute on function public.add_manual_cash_transaction(uuid,text,text,numeric,text) to authenticated;

commit;
