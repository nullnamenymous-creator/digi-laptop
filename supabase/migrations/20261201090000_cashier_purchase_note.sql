begin;

alter table public.sales
  add column if not exists purchase_note text not null default '';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.sales'::regclass
      and conname = 'sales_purchase_note_max_length'
  ) then
    alter table public.sales
      add constraint sales_purchase_note_max_length
      check (char_length(purchase_note) <= 500);
  end if;
end;
$$;

create function public.create_cashier_sale_with_note(
  _request_id uuid,
  _branch_id uuid,
  _customer_name text,
  _customer_type text,
  _payment_method text,
  _lines jsonb,
  _customer_id uuid,
  _paid_amount numeric,
  _due_date date,
  _customer_phone text,
  _discount numeric,
  _commission jsonb,
  _customer_address text,
  _referral_source text,
  _referral_note text,
  _purchase_note text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_sale uuid;
begin
  select p.organization_id into v_org
  from public.profiles p
  where p.id = (select auth.uid())
    and p.role in ('owner', 'operator');

  if v_org is null then
    raise exception 'Akun ini tidak memiliki akses kasir.';
  end if;

  v_sale := private.create_cashier_sale_with_customer(
    _request_id, _branch_id, _customer_name, _customer_type,
    _payment_method, _lines, _customer_id, _paid_amount,
    _due_date, _customer_phone, _discount, _commission,
    _customer_address, _referral_source, _referral_note
  );

  update public.sales
  set purchase_note = left(btrim(coalesce(_purchase_note, '')), 500)
  where id = v_sale and organization_id = v_org;

  if not found then
    raise exception 'Transaksi tidak ditemukan pada organisasi ini.';
  end if;

  return v_sale;
end;
$$;

revoke all on function public.create_cashier_sale_with_note(
  uuid, uuid, text, text, text, jsonb, uuid, numeric, date, text,
  numeric, jsonb, text, text, text, text
) from public, anon, authenticated;

grant execute on function public.create_cashier_sale_with_note(
  uuid, uuid, text, text, text, jsonb, uuid, numeric, date, text,
  numeric, jsonb, text, text, text, text
) to authenticated;

notify pgrst, 'reload schema';
commit;
