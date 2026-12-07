begin;

create or replace function public.withdraw_stock_units(_unit_ids uuid[], _branch_id uuid, _reason text)
returns integer
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_unit_id uuid;
  v_count integer := 0;
begin
  if _branch_id is null then
    raise exception 'Cabang tidak valid.';
  end if;
  if _unit_ids is null or cardinality(_unit_ids) not between 1 and 100 then
    raise exception 'Pilih 1 sampai 100 unit dalam satu kali koreksi.';
  end if;
  if exists (
    select 1 from unnest(_unit_ids) as selected(unit_id) where unit_id is null
  ) then
    raise exception 'Pilihan unit tidak valid. Muat ulang daftar stok.';
  end if;
  if exists (
    select selected.unit_id
    from unnest(_unit_ids) as selected(unit_id)
    group by selected.unit_id
    having count(*) > 1
  ) then
    raise exception 'Ada unit yang terpilih lebih dari satu kali.';
  end if;
  if char_length(btrim(coalesce(_reason, ''))) not between 3 and 300 then
    raise exception 'Isi alasan koreksi sepanjang 3 sampai 300 karakter.';
  end if;

  foreach v_unit_id in array _unit_ids loop
    perform public.withdraw_stock_unit(v_unit_id, _branch_id, _reason);
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$function$;

revoke all on function public.withdraw_stock_units(uuid[], uuid, text) from public, anon;
grant execute on function public.withdraw_stock_units(uuid[], uuid, text) to authenticated;

notify pgrst, 'reload schema';
commit;
