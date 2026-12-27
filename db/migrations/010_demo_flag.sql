-- Demo işareti. Aynı kod hem herkese açık demoda hem gerçek bir işletmede çalışır; aradaki
-- farkı veritabanının kendisi bilir. İşaret kapalıyken gece sıfırlaması, demo sınırları,
-- örnek sipariş ve şifresiz rol seçimi (lib/session.ts) çalışmaz.

create table app_settings (
  only_row boolean primary key default true check (only_row),
  is_demo boolean not null
);

-- Bu dosyadan önce kanal ve tedarikçi yalnızca demo verisiyle eklenebiliyordu. Demo kanalı ve
-- demo tedarikçisi olan veritabanı demodur; boş ya da başka kayıtlı veritabanı değildir.
insert into app_settings (is_demo)
select exists (select 1 from channels where name = 'Pazaryeri A')
   and exists (select 1 from suppliers where name = 'Kuşluk Ayakkabı İmalat');

-- Satır yoksa da "demo değil" sayılır: şüphede kalınca veri korunur.
create function is_demo() returns boolean
language sql stable as $$
  select coalesce((select s.is_demo from app_settings s), false)
$$;

-- İşaret yalnızca boş veritabanında açılır. Kayıt varken açılabilseydi ilk gece hepsi silinirdi.
create function guard_demo_flag() returns trigger
language plpgsql as $$
begin
  if new.is_demo and not is_demo() and (
       exists (select 1 from channels) or exists (select 1 from suppliers)
       or exists (select 1 from products) or exists (select 1 from customers)) then
    raise exception 'Bu veritabanı demo yapılamaz, içinde kayıt var.';
  end if;
  return new;
end $$;

create trigger demo_flag before insert or update on app_settings
  for each row execute function guard_demo_flag();

-- 002'deki istisna artık yalnızca demoda geçerli.
create or replace function forbid_change() returns trigger
language plpgsql as $$
begin
  -- Tek istisna: demo verisinin gece başa dönmesi (reset_demo).
  if tg_op = 'TRUNCATE' and current_setting('erp.demo_reset', true) = 'on' and is_demo() then
    return null;
  end if;
  raise exception 'Bu kayıt değiştirilemez ve silinemez. Düzeltme ters kayıtla yapılır.';
end $$;

create or replace function guard_demo_limit() returns trigger
language plpgsql as $$
declare
  v_total integer;
  v_limit integer;
  v_label text;
begin
  if not is_demo() then
    return null;
  end if;
  perform pg_advisory_xact_lock(hashtext('demo_limit'), hashtext(tg_table_name));
  if tg_table_name = 'product_variants' then
    v_limit := 500;
    v_label := 'varyant';
    select count(*) into v_total from product_variants;
  elsif tg_table_name = 'channels' then
    v_limit := 10;
    v_label := 'kanal';
    select count(*) into v_total from channels;
  elsif tg_table_name = 'suppliers' then
    v_limit := 50;
    v_label := 'tedarikçi';
    select count(*) into v_total from suppliers;
  else
    v_limit := 200;
    v_label := 'bekleyen';
    select count(*) into v_total from waitlist_entries where status in ('waiting', 'notified');
  end if;
  if v_total > v_limit then
    raise exception 'Demoda en fazla % % olabilir. Eklenenler gece silinir, yarın yeniden deneyin.', v_limit, v_label;
  end if;
  return null;
end $$;

-- Kanal ve tedarikçi artık ekrandan eklenebiliyor.
create trigger demo_limit after insert on channels
  for each statement execute function guard_demo_limit();
create trigger demo_limit after insert on suppliers
  for each statement execute function guard_demo_limit();
alter table channels add check (length(trim(name)) between 2 and 40);
alter table suppliers add check (length(trim(name)) between 2 and 60);

-- Örnek sipariş ve "Siparişe çevir" demonun üç hazır kanalını kullanır. Bir ziyaretçi onları
-- bozarsa sonrakiler akşama kadar deneyemez; oranla oynamak isteyen kendi kanalını ekler.
create function guard_sample_channels() returns trigger
language plpgsql as $$
begin
  if old.id <= 3 and is_demo() then
    raise exception 'Hazır kanallar demoda değiştirilemez. Yeni bir kanal ekleyip onda deneyin.';
  end if;
  return new;
end $$;
create trigger sample_channels before update on channels
  for each row execute function guard_sample_channels();

create or replace function create_sample_order(p_at timestamptz default now()) returns integer
language plpgsql as $$
declare
  v_variant_id integer := random_variant(1);
begin
  if not is_demo() then
    raise exception 'Örnek sipariş yalnızca demoda açılır.';
  end if;
  if v_variant_id is null then
    raise exception 'Satılabilir ürün kalmadı. Önce mal kabul yapın.';
  end if;
  return create_sales_order(
    (select id from channels where is_marketplace and id <= 3 order by random() limit 1),
    random_customer(),
    jsonb_build_array(jsonb_build_object('variant_id', v_variant_id, 'quantity', 1)),
    'system', p_at);
end $$;

-- Her gece çağrılır: herkese açık demoda yazılan her şeyi siler, baştan kurar.
-- Tek işlemdir; o sırada bakan biri ya eski ya yeni hali görür. Aynı anda işlem yapan biriyle
-- karşılıklı kilitlenirse PostgreSQL birini iptal eder; çağıran yeniden dener (api/cron/reset).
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
    returns, return_lines, payouts, payout_lines, stock_movements, journal_entries, journal_lines
    restart identity;
  perform set_config('erp.demo_reset', 'off', true);
  perform seed_demo();
  perform fill_demo_codes();
end $$;

-- Canlıdaki demo, ilk gece sıfırlamasını beklemeden barkodlanır.
select fill_demo_codes() where is_demo();
