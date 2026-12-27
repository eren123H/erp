-- Dosyadan toplu yükleme. Satırlar uygulamada denetlenip gelir (lib/import); burada tek işlemde
-- yazılır: ya hepsi ya hiçbiri. Stok ve fişler ekranların kullandığı fonksiyonlarla oluşur.

-- p_rows: [{"name","category","price","vat_rate","color","size","barcode","sku","reorder_level","quantity","unit_cost"}]
-- Eklenen varyant sayısını döndürür. Kayıtlı varyantta yalnızca boş barkod ve stok kodu dolar.
create function import_products(p_rows jsonb, p_actor actor_role) returns integer
language plpgsql as $$
declare
  v_added integer;
  v_row record;
begin
  create temporary table import_rows on commit drop as
  select * from rows from (jsonb_to_recordset(p_rows) as (
    name text, category text, price numeric, vat_rate numeric, color text, size text,
    barcode text, sku text, reorder_level integer, quantity integer, unit_cost numeric
  )) with ordinality as t(name, category, price, vat_rate, color, size, barcode, sku, reorder_level, quantity, unit_cost, line);

  insert into products (name, category, price, vat_rate)
  select name, category, price, vat_rate
    from (select distinct on (name) * from import_rows order by name, line) r
   where not exists (select 1 from products p where p.name = r.name)
   order by line;

  -- Boş kodlar önce dolar, yeni varyantlar sonra eklenir.
  update product_variants v
     set barcode = coalesce(v.barcode, r.barcode), sku = coalesce(v.sku, r.sku)
    from import_rows r join products p on p.name = r.name
   where v.product_id = p.id and v.color = r.color and v.size = r.size
     and (v.barcode is null and r.barcode is not null or v.sku is null and r.sku is not null);

  insert into product_variants (product_id, color, size, barcode, sku, reorder_level)
  select p.id, r.color, r.size, r.barcode, r.sku, r.reorder_level
    from import_rows r join products p on p.name = r.name
   where not exists (select 1 from product_variants v
                      where v.product_id = p.id and v.color = r.color and v.size = r.size)
   order by r.line;
  get diagnostics v_added = row_count;

  for v_row in
    select v.id, r.quantity, r.unit_cost
      from import_rows r
      join products p on p.name = r.name
      join product_variants v on v.product_id = p.id and v.color = r.color and v.size = r.size
     where r.quantity > 0
     order by v.id
  loop
    perform record_opening(v_row.id, v_row.quantity, v_row.unit_cost, p_actor);
  end loop;
  return v_added;
end $$;

-- p_rows: [{"variant_id", "counted", "expected"}]. expected: önizlemede görülen eldeki adet.
-- Arada sevk ya da mal kabul olduysa sayım artık doğru değildir, hiçbiri yazılmaz.
create function import_counts(p_rows jsonb, p_actor actor_role) returns void
language plpgsql as $$
declare
  v_row record;
begin
  for v_row in
    select variant_id, counted, expected
      from jsonb_to_recordset(p_rows) as r(variant_id integer, counted integer, expected integer)
     order by variant_id
  loop
    perform 1 from product_variants where id = v_row.variant_id for no key update;
    if (select on_hand from variant_stock where variant_id = v_row.variant_id) is distinct from v_row.expected then
      raise exception 'Önizlemeden sonra stok değişti: %. Dosyayı yeniden seçin.', variant_label(v_row.variant_id);
    end if;
    perform record_count(v_row.variant_id, v_row.counted, 'Sayım dosyası', p_actor);
  end loop;
end $$;
