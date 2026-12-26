-- Bütün tablolar. İş kuralları sonraki dosyalarda.
-- Para: numeric(12,2) ya da numeric(14,2). Oranlar yüzde olarak durur: 10 = %10.
-- Fiyat ve maliyetteki üst sınır yazım hatasını yakalar: virgülü unutulan bir tutar kaydedilmez.

create type actor_role as enum ('admin', 'sales', 'warehouse', 'accounting', 'system');

-- ---------------------------------------------------------------- Ürün ve stok

create table products (
  id integer generated always as identity primary key,
  name text not null unique check (length(trim(name)) between 2 and 80),
  category text not null check (length(trim(category)) between 2 and 40),
  price numeric(12,2) not null check (price > 0 and price < 1000000), -- KDV dahil satış fiyatı
  vat_rate numeric(5,2) not null check (vat_rate between 0 and 100)
);

-- Varyant: ürünün belli renk ve bedeni. Stok burada tutulur.
create table product_variants (
  id integer generated always as identity primary key,
  product_id integer not null references products,
  color text not null check (length(trim(color)) between 1 and 30),
  size text not null check (length(trim(size)) between 1 and 15),
  reorder_level integer not null default 3 check (reorder_level between 0 and 10000),
  unique (product_id, color, size)
);

create type movement_type as enum (
  'opening',   -- açılış
  'receipt',   -- mal kabul
  'shipment',  -- sevk
  'return',    -- iade girişi
  'count',     -- sayım farkı
  'damage'     -- hasar
);

-- Stoku artıran ya da azaltan her kayıt. Eldeki adet bu tablonun toplamıdır.
create table stock_movements (
  id integer generated always as identity primary key,
  variant_id integer not null references product_variants,
  type movement_type not null,
  quantity integer not null check (quantity <> 0),             -- giriş +, çıkış −
  total_cost numeric(14,2) not null,                           -- hareketin mal değeri, aynı işaretle
  note text check (length(note) <= 200),
  actor actor_role not null,
  occurred_at timestamptz not null default now(),
  reverses_id integer unique references stock_movements,       -- ters kayıtsa düzelttiği hareket
  check (total_cost = 0 or sign(total_cost) = sign(quantity)),
  check (case type
    when 'opening' then quantity > 0
    when 'receipt' then quantity > 0
    when 'return' then quantity > 0
    when 'shipment' then quantity < 0
    when 'damage' then quantity < 0 or reverses_id is not null
    else true
  end)
);
create index on stock_movements (variant_id, id);

-- ------------------------------------------------------------------ Satın alma

create table suppliers (
  id integer generated always as identity primary key,
  name text not null unique
);

create table purchase_orders (
  id integer generated always as identity (start with 501) primary key,
  supplier_id integer not null references suppliers,
  ordered_at timestamptz not null default now(),
  actor actor_role not null
);

create table purchase_order_lines (
  id integer generated always as identity primary key,
  purchase_order_id integer not null references purchase_orders,
  variant_id integer not null references product_variants,
  quantity integer not null check (quantity between 1 and 10000),
  unit_cost numeric(12,2) not null check (unit_cost > 0 and unit_cost < 1000000), -- KDV hariç alış fiyatı
  vat_rate numeric(5,2) not null,
  unique (purchase_order_id, variant_id)
);
create index on purchase_order_lines (variant_id);

create table goods_receipts (
  id integer generated always as identity primary key,
  purchase_order_id integer not null references purchase_orders,
  received_at timestamptz not null default now(),
  actor actor_role not null
);
create index on goods_receipts (purchase_order_id);

create table goods_receipt_lines (
  id integer generated always as identity primary key,
  goods_receipt_id integer not null references goods_receipts,
  purchase_order_line_id integer not null references purchase_order_lines,
  quantity integer not null check (quantity > 0),
  unique (goods_receipt_id, purchase_order_line_id)
);
create index on goods_receipt_lines (purchase_order_line_id);

-- ----------------------------------------------------------------------- Satış

-- Kesinti oranları kanalın ayarında durur, satış anında siparişe kopyalanır.
create table channels (
  id integer generated always as identity primary key,
  name text not null unique,
  is_marketplace boolean not null,
  commission_rate numeric(5,2) not null check (commission_rate between 0 and 100),
  withholding_rate numeric(5,2) not null check (withholding_rate between 0 and 100), -- stopaj
  shipping_fee numeric(12,2) not null check (shipping_fee >= 0),                     -- KDV dahil
  service_vat_rate numeric(5,2) not null check (service_vat_rate between 0 and 100)  -- komisyon ve kargonun KDV'si
);

create table customers (
  id integer generated always as identity primary key,
  name text not null check (length(trim(name)) between 2 and 60),
  city text not null check (length(trim(city)) between 2 and 40),
  unique (name, city)
);

create type order_status as enum ('new', 'approved', 'shipped', 'completed', 'cancelled', 'returned');

create table sales_orders (
  id integer generated always as identity (start with 1001) primary key,
  channel_id integer not null references channels,
  customer_id integer not null references customers,
  status order_status not null default 'new',
  shipping_fee numeric(12,2) not null,
  service_vat_rate numeric(5,2) not null,
  actor actor_role not null,
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  shipped_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz
);
create index on sales_orders (status);

create table sales_order_lines (
  id integer generated always as identity primary key,
  sales_order_id integer not null references sales_orders,
  variant_id integer not null references product_variants,
  quantity integer not null check (quantity between 1 and 1000),
  unit_price numeric(12,2) not null check (unit_price > 0),    -- KDV dahil
  vat_rate numeric(5,2) not null,
  commission_rate numeric(5,2) not null,
  withholding_rate numeric(5,2) not null,
  unique (sales_order_id, variant_id)
);
create index on sales_order_lines (variant_id);

create type return_reason as enum ('size', 'defect', 'changed_mind', 'wrong_item', 'other');

create table returns (
  id integer generated always as identity primary key,
  sales_order_id integer not null references sales_orders,
  reason return_reason not null,
  shipping_fee numeric(12,2) not null,                         -- dönüş kargosu, KDV dahil
  service_vat_rate numeric(5,2) not null,
  received_at timestamptz not null default now(),
  actor actor_role not null
);
create index on returns (sales_order_id);

-- Tutarlar iade anında hesaplanıp burada saklanır.
create table return_lines (
  id integer generated always as identity primary key,
  return_id integer not null references returns,
  sales_order_line_id integer not null references sales_order_lines,
  quantity integer not null check (quantity > 0),
  is_damaged boolean not null default false,
  net numeric(12,2) not null,
  vat numeric(12,2) not null,
  commission_net numeric(12,2) not null,
  commission_vat numeric(12,2) not null,
  withholding numeric(12,2) not null,
  unique (return_id, sales_order_line_id, is_damaged)
);
create index on return_lines (sales_order_line_id);

create type waitlist_status as enum ('waiting', 'notified', 'ordered', 'cancelled');

create table waitlist_entries (
  id integer generated always as identity primary key,
  variant_id integer not null references product_variants,
  customer_id integer not null references customers,
  quantity integer not null check (quantity between 1 and 100),
  status waitlist_status not null default 'waiting',
  created_at timestamptz not null default now(),
  notified_at timestamptz,
  sales_order_id integer unique references sales_orders,
  check ((status = 'ordered') = (sales_order_id is not null))
);
create index on waitlist_entries (variant_id, created_at);

-- -------------------------------------------------------------------- Muhasebe

create table accounts (
  code text primary key check (code ~ '^[0-9]{3}$'),
  name text not null
);

insert into accounts (code, name) values
  ('102', 'Bankalar'),
  ('120', 'Alıcılar'),
  ('153', 'Ticari Mallar'),
  ('191', 'İndirilecek KDV'),
  ('193', 'Peşin Ödenen Vergiler'),
  ('197', 'Sayım ve Tesellüm Noksanları'),
  ('320', 'Satıcılar'),
  ('391', 'Hesaplanan KDV'),
  ('397', 'Sayım ve Tesellüm Fazlaları'),
  ('500', 'Sermaye'),
  ('600', 'Yurt İçi Satışlar'),
  ('610', 'Satıştan İadeler'),
  ('621', 'Satılan Ticari Mallar Maliyeti'),
  ('689', 'Diğer Olağandışı Gider ve Zararlar'),
  ('760', 'Pazarlama Satış Dağıtım Giderleri');

-- Hakediş: pazaryerinin kesintilerden sonra yatırdığı para.
create table payouts (
  id integer generated always as identity primary key,
  channel_id integer not null references channels,
  paid_at timestamptz not null default now(),
  expected_amount numeric(14,2) not null,
  paid_amount numeric(14,2) not null,
  difference numeric(14,2) generated always as (expected_amount - paid_amount) stored,
  actor actor_role not null
);

-- Bir satır ya bir siparişi ya bir iadeyi kapatır; ikisi de yalnızca bir kez ödenir.
create table payout_lines (
  id integer generated always as identity primary key,
  payout_id integer not null references payouts,
  sales_order_id integer unique references sales_orders,
  return_id integer unique references returns,
  gross numeric(12,2) not null,
  commission numeric(12,2) not null,
  shipping numeric(12,2) not null,
  withholding numeric(12,2) not null,
  net numeric(12,2) generated always as (gross - commission - shipping - withholding) stored,
  check (num_nonnulls(sales_order_id, return_id) = 1)
);
create index on payout_lines (payout_id);

create type journal_kind as enum (
  'opening', 'receipt', 'count', 'damage',
  'sale', 'cost_of_sale', 'channel_fees', 'payout',
  'sales_return', 'return_stock', 'return_commission', 'return_shipping'
);

-- Fiş. Hangi işlemden doğduğu kaynak sütunlarında durur.
create table journal_entries (
  id integer generated always as identity primary key,
  kind journal_kind not null,
  description text not null,
  occurred_at timestamptz not null default now(),
  actor actor_role not null,
  stock_movement_id integer references stock_movements,
  goods_receipt_id integer references goods_receipts,
  sales_order_id integer references sales_orders,
  return_id integer references returns,
  payout_id integer references payouts,
  created_xid xid8 not null default pg_current_xact_id()       -- fişi yazan işlem; bkz. 002_guards.sql
);
create index on journal_entries (sales_order_id);
create index on journal_entries (stock_movement_id);
create index on journal_entries (goods_receipt_id);
create index on journal_entries (payout_id);

create table journal_lines (
  id integer generated always as identity primary key,
  journal_entry_id integer not null references journal_entries,
  account_code text not null references accounts,
  debit numeric(14,2) not null default 0 check (debit >= 0),   -- borç
  credit numeric(14,2) not null default 0 check (credit >= 0), -- alacak
  check ((debit = 0) <> (credit = 0))
);
create index on journal_lines (journal_entry_id);
create index on journal_lines (account_code);

-- ------------------------------------------- Stok hareketinin nereden doğduğu

alter table stock_movements
  add column goods_receipt_line_id integer references goods_receipt_lines,
  add column sales_order_line_id integer references sales_order_lines,
  add column return_line_id integer references return_lines;
create index on stock_movements (sales_order_line_id);
create index on stock_movements (return_line_id);
