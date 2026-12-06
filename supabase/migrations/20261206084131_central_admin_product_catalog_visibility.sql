create or replace function private.limit_central_admin_product_changes()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if private.is_central_admin(new.organization_id) then
    if tg_op = 'INSERT' then
      if new.is_public and lower(btrim(coalesce(new.category, ''))) = 'sparepart' then
        raise exception 'Sparepart internal toko tidak dapat ditampilkan di katalog publik.';
      end if;
    elsif tg_op = 'UPDATE' then
      if (to_jsonb(new) - array['name','brand','model','description','specifications','image_path','gallery_paths','warranty_months','catalog_discount','cost_price','retail_price','reseller_price','is_public','updated_at'])
        is distinct from
         (to_jsonb(old) - array['name','brand','model','description','specifications','image_path','gallery_paths','warranty_months','catalog_discount','cost_price','retail_price','reseller_price','is_public','updated_at']) then
        raise exception 'Admin Pusat hanya dapat memperbarui identitas, spesifikasi, garansi, foto produk, modal, harga jual, potongan, dan visibilitas katalog.';
      end if;
      if lower(btrim(coalesce(new.category, ''))) = 'sparepart'
         and new.is_public is distinct from old.is_public
         and new.is_public then
        raise exception 'Sparepart internal toko tidak dapat ditampilkan di katalog publik.';
      end if;
    end if;
  end if;
  return new;
end;
$function$;
