begin;

-- Manual operating expenses are entered only by the Owner. Operators retain
-- their existing permission to record manual income.
create or replace function private.add_manual_cash_transaction(
  _branch_id uuid,
  _direction text,
  _category text,
  _amount numeric,
  _description text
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

  insert into public.cash_transactions(
    organization_id, branch_id, direction, category, amount, description, source_type, created_by
  ) values (
    v_org, _branch_id, _direction, _category, _amount, coalesce(trim(_description), ''), 'manual', v_uid
  ) returning id into v_id;

  return v_id;
end;
$$;

-- Investor reports use the protected summary RPC; raw cash rows are not part
-- of the investor UI. Hide manual payroll/bonus/other expenses from other
-- operating roles while keeping branch purchase and repair cash visible.
drop policy if exists investor_cash on public.cash_transactions;
drop policy if exists cash_transactions_role_visibility on public.cash_transactions;
create policy cash_transactions_role_visibility on public.cash_transactions
  as restrictive for select to authenticated
  using (
    private.is_owner(organization_id)
    or (
      not exists (
        select 1 from public.profiles p
        where p.id = (select auth.uid()) and p.role = 'investor'
      )
      and not (direction = 'expense' and coalesce(source_type, '') = 'manual')
    )
  );

commit;
