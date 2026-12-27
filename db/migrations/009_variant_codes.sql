-- Barkod ve stok kodu. Dışarıdan gelen satırın hangi varyant olduğu bunlardan, yoksa ürün adı,
-- renk ve bedenden bulunur.

-- Yazılış farkını siler: büyük küçük harf, ı/i, "42.5" ile "42,5", virgülden sonraki boşluk.
-- lib/actions/input.ts içindeki sameKey ile aynı kuraldır; biri değişirse öteki de değişir.
create function same_key(p_text text) returns text
language sql immutable parallel safe
return regexp_replace(regexp_replace(
  lower(translate(p_text, 'Iİı', 'iii') collate pg_c_utf8), '([0-9])\.(?=[0-9])', '\1,', 'g'), '([,;]) +', '\1', 'g');

-- Yalnızca yazılışı farklı iki kayıt olamaz: "Krampon" ile "KRAMPON" yan yana durursa dosyadaki satır
-- yanlış ürüne yazılabilir.
create unique index products_same_name on products (same_key(name));
create unique index product_variants_same_variant on product_variants (product_id, same_key(color), same_key(size));

-- İki kod da boş kalabilir; doluysa programda tektir.
alter table product_variants
  add column barcode text check (barcode ~ '^[^[:space:]]{3,40}$'),
  add column sku text check (sku = trim(sku) and length(sku) between 1 and 40);
create unique index product_variants_barcode_key on product_variants (same_key(barcode));
create unique index product_variants_sku_key on product_variants (same_key(sku));

-- Demo barkodları sıra numarasından üretilir. 2 ile başlayan EAN-13 mağaza içi kullanıma
-- ayrılmıştır, bu yüzden gerçek bir ürünün barkoduyla çakışmaz. Son hane kontrol hanesidir.
create function fill_demo_codes() returns void
language sql as $$
  update product_variants v
     set sku = 'DK-' || lpad(v.id::text, 4, '0'),
         barcode = c.body || (10 - (
           select sum(substr(c.body, i, 1)::integer * case when i % 2 = 0 then 3 else 1 end)
             from generate_series(1, 12) i) % 10) % 10
    from (select id, '29' || lpad(id::text, 10, '0') as body from product_variants) c
   where c.id = v.id and v.barcode is null and v.sku is null
$$;
