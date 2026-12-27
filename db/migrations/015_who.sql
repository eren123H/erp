-- Kim yaptı. Uygulama her yazmadan önce, aynı işlemin içinde kişiyi söyler (lib/db.ts, actAs):
--   erp.user_id  giriş yapan kişi      erp.role  o işe izin veren rolü
-- Kaydı tetikleyiciler yazar; uygulama yazmayı unutamaz, başkasının adını veremez, sonradan da değiştiremez.
-- Demoda kişi yoktur, yalnızca rol görünür.

-- ------------------------------------------------- Gerçek kurulumda müşteri adı tutulmaz
-- Bu dosyadan önce girilmiş adlar siparişten ayrılıp silinir, siparişler kalır. Bekleyen listesinde kayıt
-- varsa dosya durur ve hiçbir şey değişmez; o kayıtları silmek kişinin kararıdır.
-- Demodaki adlar uydurmadır, onlara dokunulmaz.
do $$
begin
  if not is_demo() and exists (select 1 from waitlist_entries) then
    raise exception 'Bekleyenler listesinde kayıt var. Bu liste gerçek kurulumda kapandı ve müşteri adları siliniyor. Kayıtlar gerekmiyorsa önce şunu çalıştırın: delete from waitlist_entries';
  end if;
end $$;
alter table sales_orders alter column customer_id drop not null;
update sales_orders set customer_id = null where not is_demo();
delete from customers where not is_demo();

-- ------------------------------------------------------------------- İşlemi yapan kişi

-- Demoda ve terminal komutunda (npm run user:admin) boş döner. Gerçek kurulumda kişisi belli olmayan iş reddedilir.
create function acting_user() returns integer
language plpgsql stable as $$
declare
  v_user_id integer := nullif(current_setting('erp.user_id', true), '')::integer;
begin
  if v_user_id is null and not is_demo() and current_setting('erp.terminal', true) is distinct from 'on' then
    raise exception 'İşlemi yapan kişi belli değil, hiçbir şey kaydedilmedi.';
  end if;
  return v_user_id;
end $$;

create function require_person() returns trigger
language plpgsql as $$
begin
  perform acting_user();
  return null;
end $$;

do $$
declare
  v_table text;
begin
  foreach v_table in array array['channels', 'customers', 'goods_receipt_lines', 'goods_receipts', 'journal_entries',
    'journal_lines', 'payout_lines', 'payouts', 'product_variants', 'products', 'purchase_order_lines', 'purchase_orders',
    'return_lines', 'returns', 'sales_order_lines', 'sales_orders', 'stock_movements', 'suppliers', 'users',
    'waitlist_entries'] loop
    execute format('create trigger known_person before insert or update or delete or truncate on %I
      for each statement execute function require_person()', v_table);
  end loop;
end $$;

-- Rolü zaten yazılan kayıtlara kişi de eklenir. Eski kayıtlarda boş kalır, orada rol görünür.
create function stamp_person() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id;
    new.actor := old.actor;
  else
    new.user_id := acting_user();
  end if;
  return new;
end $$;

do $$
declare
  v_table text;
begin
  foreach v_table in array array['stock_movements', 'purchase_orders', 'goods_receipts', 'sales_orders', 'returns',
    'payouts', 'journal_entries'] loop
    execute format('alter table %I add column user_id integer references users', v_table);
    execute format('create trigger stamp_person before insert or update on %I for each row execute function stamp_person()', v_table);
  end loop;
end $$;

-- Görünüm, sonradan eklenen sütunu kendiliğinden göstermez.
create or replace view movement_history as
select id, variant_id, type, quantity, total_cost, note, actor, occurred_at, reverses_id, goods_receipt_line_id,
       sales_order_line_id, return_line_id,
       (sum(quantity) over running - quantity)::integer as on_hand_before,
       (sum(quantity) over running)::integer as on_hand_after,
       user_id
  from stock_movements
window running as (partition by variant_id order by id);

-- ------------------------------------------------------------------- Değişiklik defteri
-- Üzerine yazılan bilgilerin eskisi: fiyat, oran, sipariş durumu, kullanıcının rolleri.

create table change_log (
  id integer generated always as identity primary key,
  changed_at timestamptz not null default now(),
  table_name text not null,
  record_id integer not null,
  field text not null,                 -- 'created': kayıt o anda eklendi
  old_value text,
  new_value text,
  user_id integer references users,
  role actor_role                      -- ikisi de boşsa terminal komutu
);
create index on change_log (table_name, record_id);

create trigger immutable before update or delete on change_log
  for each row execute function forbid_change();
create trigger no_truncate before truncate on change_log
  for each statement execute function forbid_change();
create trigger stamp_person before insert on change_log
  for each row execute function stamp_person();

-- İzlenecek sütunlar tetikleyicinin parametreleridir.
create function log_change() returns trigger
language plpgsql as $$
declare
  v_user_id integer := acting_user();
  v_role actor_role := nullif(current_setting('erp.role', true), '')::actor_role;
  v_field text;
  v_old text;
  v_new text;
begin
  -- Demo verisi kurulurken rol de yoktur; defter ziyaretçinin değişikliklerine kalsın.
  if is_demo() and v_role is null then
    return null;
  end if;
  if tg_op = 'INSERT' then
    insert into change_log (table_name, record_id, field, user_id, role)
    values (tg_table_name, new.id, 'created', v_user_id, v_role);
    return null;
  end if;
  foreach v_field in array tg_argv loop
    v_old := to_jsonb(old) ->> v_field;
    v_new := to_jsonb(new) ->> v_field;
    continue when v_old is not distinct from v_new;
    if v_field = 'password_hash' then
      -- Özetin kendisi deftere girmez, yalnızca değiştiği yazılır.
      v_field := 'password';
      v_old := null;
      v_new := null;
    elsif v_field = 'roles' then
      v_old := array_to_string(old.roles, ', ');
      v_new := array_to_string(new.roles, ', ');
    end if;
    insert into change_log (table_name, record_id, field, old_value, new_value, user_id, role)
    values (tg_table_name, new.id, v_field, v_old, v_new, v_user_id, v_role);
  end loop;
  return null;
end $$;

create trigger log_change after insert or update on products
  for each row execute function log_change('name', 'category', 'price', 'vat_rate');
create trigger log_change after insert or update on channels
  for each row execute function log_change('name', 'is_marketplace', 'commission_rate', 'withholding_rate', 'shipping_fee', 'service_vat_rate');
create trigger log_change after insert or update on users
  for each row execute function log_change('name', 'roles', 'is_active', 'password_hash');
-- Siparişi açan sales_orders'ta yazar; burada yalnızca sonraki adımlar tutulur.
create trigger log_change after update on sales_orders
  for each row execute function log_change('status');

-- 010'daki işlem aynı; defter de her gece boşalır.
create or replace function reset_demo() returns void
language plpgsql as $$
begin
  if not is_demo() then
    raise exception 'Bu veritabanı demo değil, sıfırlanamaz.';
  end if;
  perform set_config('erp.demo_reset', 'on', true);
  -- Tablolar yazıldığı sırayla kilitlenir. Siparişler başta: kargolama ve mal kabul de
  -- önce siparişi, sonra ürünü kilitler.
  truncate waitlist_entries, sales_orders, purchase_orders, channels, customers, suppliers, products,
    product_variants, sales_order_lines, purchase_order_lines, goods_receipts, goods_receipt_lines,
    returns, return_lines, payouts, payout_lines, stock_movements, journal_entries, journal_lines, change_log
    restart identity;
  perform set_config('erp.demo_reset', 'off', true);
  perform seed_demo();
  perform fill_demo_codes();
end $$;
