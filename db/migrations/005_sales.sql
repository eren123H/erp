-- Satış: sipariş yolu, iade, bekleyen müşteri, kâr.

-- ------------------------------------------------------------- Tutar hesapları

-- Bir satırın bütün tutarları tek yerde. Fiyat, komisyon ve kargo KDV dahil gelir.
create function line_amounts(
  p_quantity integer, p_unit_price numeric, p_vat_rate numeric,
  p_commission_rate numeric, p_withholding_rate numeric, p_service_vat_rate numeric
) returns table (
  gross numeric, net numeric, vat numeric,
  commission numeric, commission_net numeric, commission_vat numeric,
  withholding numeric
)
language sql immutable as $$
  select g.gross, n.net, g.gross - n.net,
         c.commission, cn.net, c.commission - cn.net,
         round(n.net * p_withholding_rate / 100, 2)
    from (select round(p_quantity * p_unit_price, 2) as gross) g
   cross join lateral (select round(g.gross / (1 + p_vat_rate / 100), 2) as net) n
   cross join lateral (select round(g.gross * p_commission_rate / 100, 2) as commission) c
   cross join lateral (select round(c.commission / (1 + p_service_vat_rate / 100), 2) as net) cn
$$;

create function net_of_vat(p_gross numeric, p_vat_rate numeric) returns numeric
language sql immutable as $$
  select round(p_gross / (1 + p_vat_rate / 100), 2)
$$;

-- Siparişin tutarları. payable: pazaryerinin kesintilerden sonra yatıracağı para.
create view sales_order_amounts as
select o.id as sales_order_id,
       sum(a.gross) as gross, sum(a.net) as net, sum(a.vat) as vat,
       sum(a.commission) as commission, sum(a.commission_net) as commission_net,
       sum(a.commission_vat) as commission_vat, sum(a.withholding) as withholding,
       o.shipping_fee,
       net_of_vat(o.shipping_fee, o.service_vat_rate) as shipping_net,
       o.shipping_fee - net_of_vat(o.shipping_fee, o.service_vat_rate) as shipping_vat,
       sum(a.gross) - sum(a.commission) - o.shipping_fee - sum(a.withholding) as payable
  from sales_orders o
  join sales_order_lines l on l.sales_order_id = o.id
 cross join lateral line_amounts(l.quantity, l.unit_price, l.vat_rate,
         l.commission_rate, l.withholding_rate, o.service_vat_rate) a
 group by o.id;

create view return_amounts as
select r.id as return_id, r.sales_order_id,
       sum(l.net + l.vat) as gross, sum(l.net) as net, sum(l.vat) as vat,
       sum(l.commission_net + l.commission_vat) as commission,
       sum(l.commission_net) as commission_net, sum(l.commission_vat) as commission_vat,
       sum(l.withholding) as withholding,
       r.shipping_fee,
       net_of_vat(r.shipping_fee, r.service_vat_rate) as shipping_net,
       r.shipping_fee - net_of_vat(r.shipping_fee, r.service_vat_rate) as shipping_vat
  from returns r
  join return_lines l on l.return_id = r.id
 group by r.id;

-- Kâr = net satış − ürün maliyeti − komisyon − kargo (hepsi KDV hariç).
-- İadede satış, maliyet ve komisyon geri döner; iki kargo gider olarak kalır.
-- Stopaj burada yok: gider değil, peşin ödenmiş vergidir.
create view sales_order_profit as
with cost as (
  select l.sales_order_id, -sum(m.total_cost) as product_cost
    from stock_movements m
    join sales_order_lines l on l.id = m.sales_order_line_id
   where m.type in ('shipment', 'return')
   group by l.sales_order_id
), returned as (
  select sales_order_id, sum(net) as net, sum(commission_net) as commission_net,
         sum(shipping_net) as shipping_net
    from return_amounts group by sales_order_id
), parts as (
  select a.sales_order_id,
         a.net - coalesce(r.net, 0) as net_sales,
         c.product_cost,
         a.commission_net - coalesce(r.commission_net, 0) as commission,
         a.shipping_net + coalesce(r.shipping_net, 0) as shipping
    from sales_order_amounts a
    join cost c on c.sales_order_id = a.sales_order_id
    left join returned r on r.sales_order_id = a.sales_order_id
)
select *, net_sales - product_cost - commission - shipping as profit from parts;

-- Siparişten bankaya kalan para: satıştan kesintiler, varsa iadeler düşülür.
create view sales_order_bank as
with returned as (
  select sales_order_id, sum(gross) as gross, sum(commission) as commission,
         sum(shipping_fee) as shipping, sum(withholding) as withholding
    from return_amounts group by sales_order_id
), parts as (
  select a.sales_order_id,
         a.gross - coalesce(r.gross, 0) as gross,
         a.commission - coalesce(r.commission, 0) as commission,
         a.shipping_fee + coalesce(r.shipping, 0) as shipping,
         a.withholding - coalesce(r.withholding, 0) as withholding
    from sales_order_amounts a
    left join returned r on r.sales_order_id = a.sales_order_id
)
select *, gross - commission - shipping - withholding as payable from parts;

-- ---------------------------------------------------------------- Sipariş yolu

-- Yeni sipariş. Fiyat ve KDV üründen, kesintiler kanaldan o anda kopyalanır.
-- p_lines: [{"variant_id": 1, "quantity": 1}]
create function create_sales_order(
  p_channel_id integer, p_customer_id integer, p_lines jsonb,
  p_actor actor_role, p_at timestamptz default now()
) returns integer
language plpgsql as $$
declare
  v_order_id integer;
begin
  if jsonb_array_length(p_lines) = 0 then
    raise exception 'Siparişte en az bir ürün olmalı.';
  end if;
  if (select count(*) <> count(distinct variant_id)
        from jsonb_to_recordset(p_lines) as l(variant_id integer)) then
    raise exception 'Aynı ürün siparişte yalnızca bir kez yer alabilir.';
  end if;

  insert into sales_orders (channel_id, customer_id, shipping_fee, service_vat_rate, actor, created_at)
  select c.id, p_customer_id, c.shipping_fee, c.service_vat_rate, p_actor, p_at
    from channels c where c.id = p_channel_id
  returning id into v_order_id;
  if v_order_id is null then
    raise exception 'Satış kanalı bulunamadı.';
  end if;

  insert into sales_order_lines (sales_order_id, variant_id, quantity, unit_price,
    vat_rate, commission_rate, withholding_rate)
  select v_order_id, l.variant_id, l.quantity, p.price, p.vat_rate, c.commission_rate, c.withholding_rate
    from jsonb_to_recordset(p_lines) as l(variant_id integer, quantity integer)
    join channels c on c.id = p_channel_id
    left join product_variants v on v.id = l.variant_id
    left join products p on p.id = v.product_id;
  if (select sum(quantity * unit_price) from sales_order_lines where sales_order_id = v_order_id) > 100000000 then
    raise exception 'Bir siparişin toplamı 100.000.000 TL''yi geçemez.';
  end if;
  return v_order_id;
end $$;

-- Ad ve şehirle müşteri bulur, yoksa ekler. Siparişle aynı sorguda çağrılır;
-- sipariş reddedilirse eklenen müşteri de geri alınır.
create function customer_id_for(p_name text, p_city text) returns integer
language sql as $$
  insert into customers (name, city) values (trim(p_name), trim(p_city))
  on conflict (name, city) do update set name = excluded.name
  returning id
$$;

-- Siparişi kilitler ve durumunu kontrol eder. Aynı düğmeye iki kez basılırsa
-- ikinci istek burada bekler, sonra yeni durumu görüp reddedilir.
create function lock_sales_order(p_order_id integer, p_allowed order_status[], p_message text)
returns sales_orders
language plpgsql as $$
declare
  v_order sales_orders;
begin
  select * into v_order from sales_orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception 'Sipariş bulunamadı.';
  end if;
  if not v_order.status = any (p_allowed) then
    raise exception '%', p_message;
  end if;
  return v_order;
end $$;

-- Onay: ürünler ayrılır. Ayrılan adet saklanmaz, onaylı siparişlerin toplamıdır.
create function approve_sales_order(p_order_id integer, p_at timestamptz default now())
returns void
language plpgsql as $$
declare
  v_line record;
begin
  perform lock_sales_order(p_order_id, '{new}', 'Yalnızca yeni sipariş onaylanabilir.');

  -- Varyantlar hep aynı sırada kilitlenir; iki sipariş birbirini beklerken tıkanmaz.
  perform 1 from product_variants
    where id in (select variant_id from sales_order_lines where sales_order_id = p_order_id)
    order by id for no key update;

  for v_line in
    select l.variant_id, l.quantity, s.available
      from sales_order_lines l join variant_stock s on s.variant_id = l.variant_id
     where l.sales_order_id = p_order_id
  loop
    if v_line.available < v_line.quantity then
      raise exception 'Satılabilir adet yetmiyor. %: satılabilir %, istenen %.',
        variant_label(v_line.variant_id), greatest(v_line.available, 0), v_line.quantity;
    end if;
  end loop;

  update sales_orders set status = 'approved', approved_at = p_at where id = p_order_id;
end $$;

-- Kargolama: stok düşer; satış, maliyet ve kesinti fişleri aynı anda yazılır.
create function ship_sales_order(p_order_id integer, p_actor actor_role, p_at timestamptz default now())
returns void
language plpgsql as $$
declare
  v_line record;
  v_movement stock_movements;
  v_cost numeric := 0;
  a sales_order_amounts;
begin
  perform lock_sales_order(p_order_id, '{approved}', 'Yalnızca onaylanmış sipariş kargolanabilir.');

  for v_line in
    select id, variant_id, quantity from sales_order_lines
     where sales_order_id = p_order_id order by variant_id
  loop
    v_movement := post_movement(v_line.variant_id, 'shipment', -v_line.quantity, null, p_actor, p_at,
      p_order_line_id => v_line.id);
    v_cost := v_cost - v_movement.total_cost;
  end loop;

  update sales_orders set status = 'shipped', shipped_at = p_at where id = p_order_id;

  select * into a from sales_order_amounts where sales_order_id = p_order_id;
  perform post_journal('sale', format('Satış, sipariş %s', p_order_id), p_actor, p_at,
    array['120', '600', '391'], array[a.gross, -a.net, -a.vat], p_order_id => p_order_id);
  perform post_journal('cost_of_sale', format('Satılan malın maliyeti, sipariş %s', p_order_id), p_actor, p_at,
    array['621', '153'], array[v_cost, -v_cost], p_order_id => p_order_id);
  perform post_journal('channel_fees', format('Komisyon ve kargo, sipariş %s', p_order_id), p_actor, p_at,
    array['760', '191', '320'],
    array[a.commission_net + a.shipping_net, a.commission_vat + a.shipping_vat, -(a.commission + a.shipping_fee)],
    p_order_id => p_order_id);
end $$;

create function complete_sales_order(p_order_id integer, p_at timestamptz default now())
returns void
language plpgsql as $$
begin
  perform lock_sales_order(p_order_id, '{shipped}', 'Yalnızca kargolanmış sipariş teslim edildi olur.');
  update sales_orders set status = 'completed', completed_at = p_at where id = p_order_id;
end $$;

create function cancel_sales_order(p_order_id integer, p_at timestamptz default now())
returns void
language plpgsql as $$
begin
  perform lock_sales_order(p_order_id, '{new,approved}',
    'Kargodan çıkan sipariş iptal edilemez, iade alınır.');
  update sales_orders set status = 'cancelled', cancelled_at = p_at where id = p_order_id;
end $$;

-- Bir ürünün belli andaki ayrılan adedi: o an onaylı olup henüz çıkmamış siparişler.
create function reserved_at(p_variant_id integer, p_at timestamptz) returns integer
language sql stable as $$
  select coalesce(sum(l.quantity), 0)::integer
    from sales_order_lines l join sales_orders o on o.id = l.sales_order_id
   where l.variant_id = p_variant_id
     and o.approved_at <= p_at
     and coalesce(o.shipped_at, o.cancelled_at, 'infinity') > p_at
$$;

-- İz ekranındaki "Ayrılan 1 → 0" satırları: onayda artar, kargoda ya da iptalde azalır.
create view reservation_history as
select l.sales_order_id, l.variant_id, e.event, e.occurred_at, e.change,
       reserved_at(l.variant_id, e.occurred_at) - e.change as reserved_before,
       reserved_at(l.variant_id, e.occurred_at) as reserved_after
  from sales_order_lines l
  join sales_orders o on o.id = l.sales_order_id
 cross join lateral (values
         ('approved', o.approved_at, l.quantity),
         ('shipped', o.shipped_at, -l.quantity),
         ('cancelled', case when o.approved_at is not null then o.cancelled_at end, -l.quantity)
       ) as e(event, occurred_at, change)
 where e.occurred_at is not null;

-- ----------------------------------------------------------------------- İade

create view sales_order_line_status as
select l.*, coalesce(r.returned, 0)::integer as returned,
       (l.quantity - coalesce(r.returned, 0))::integer as returnable
  from sales_order_lines l
  left join (
    select sales_order_line_id, sum(quantity) as returned
      from return_lines group by sales_order_line_id
  ) r on r.sales_order_line_id = l.id;

-- p_lines: [{"line_id": 1, "quantity": 1, "is_damaged": false}]
create function register_return(
  p_order_id integer, p_reason return_reason, p_lines jsonb,
  p_actor actor_role, p_at timestamptz default now()
) returns integer
language plpgsql as $$
declare
  v_order sales_orders;
  v_return_id integer;
  v_return_line_id integer;
  v_item record;
  v_line sales_order_line_status;
  v_shipped_cost numeric;
  v_cost numeric;
  v_total_cost numeric := 0;
  before record;
  after record;
  a return_amounts;
begin
  v_order := lock_sales_order(p_order_id, '{shipped,completed}',
    'Yalnızca kargolanmış ya da teslim edilmiş sipariş iade alınır.');
  if not exists (select 1 from jsonb_to_recordset(p_lines) as i(quantity integer) where quantity > 0) then
    raise exception 'İade adedini en az bir ürün için girin.';
  end if;

  -- Sağlam ve hasarlı adet birlikte, iade edilebilecek adedi aşamaz.
  for v_item in
    select l.variant_id, l.returnable, sum(i.quantity) as quantity
      from jsonb_to_recordset(p_lines) as i(line_id integer, quantity integer)
      join sales_order_line_status l on l.id = i.line_id and l.sales_order_id = p_order_id
     group by l.id, l.variant_id, l.returnable
    having sum(i.quantity) > l.returnable
  loop
    raise exception '%: iade edilebilecek % adet, girilen % adet.',
      variant_label(v_item.variant_id), v_item.returnable, v_item.quantity;
  end loop;

  insert into returns (sales_order_id, reason, shipping_fee, service_vat_rate, received_at, actor)
  values (p_order_id, p_reason, v_order.shipping_fee, v_order.service_vat_rate, p_at, p_actor)
  returning id into v_return_id;

  for v_item in
    select i.line_id, i.quantity, coalesce(i.is_damaged, false) as is_damaged
      from jsonb_to_recordset(p_lines) as i(line_id integer, quantity integer, is_damaged boolean)
      left join sales_order_lines l on l.id = i.line_id
     where i.quantity <> 0
     order by l.variant_id, is_damaged
  loop
    select * into v_line from sales_order_line_status
     where id = v_item.line_id and sales_order_id = p_order_id;
    if v_line.id is null then
      raise exception 'Bu ürün siparişte yok.';
    elsif v_item.quantity < 0 then
      raise exception 'İade adedi eksi olamaz.';
    end if;

    -- "Şimdiye kadar iade" ile "bu iade dahil" arasındaki fark alınır. Böylece parça
    -- parça iadelerin toplamı satırın tutarına kuruşu kuruşuna eşit olur.
    select * into before from line_amounts(v_line.returned, v_line.unit_price, v_line.vat_rate,
      v_line.commission_rate, v_line.withholding_rate, v_order.service_vat_rate);
    select * into after from line_amounts(v_line.returned + v_item.quantity, v_line.unit_price, v_line.vat_rate,
      v_line.commission_rate, v_line.withholding_rate, v_order.service_vat_rate);

    insert into return_lines (return_id, sales_order_line_id, quantity, is_damaged,
      net, vat, commission_net, commission_vat, withholding)
    values (v_return_id, v_line.id, v_item.quantity, v_item.is_damaged,
      after.net - before.net, after.vat - before.vat,
      after.commission_net - before.commission_net, after.commission_vat - before.commission_vat,
      after.withholding - before.withholding)
    returning id into v_return_line_id;

    -- Ürün, satılırken hangi maliyetle çıktıysa onunla geri girer.
    select -total_cost into v_shipped_cost from stock_movements
     where sales_order_line_id = v_line.id and type = 'shipment';
    v_cost := round(v_shipped_cost * (v_line.returned + v_item.quantity) / v_line.quantity, 2)
            - round(v_shipped_cost * v_line.returned / v_line.quantity, 2);
    v_total_cost := v_total_cost + v_cost;

    perform post_movement(v_line.variant_id, 'return', v_item.quantity, v_cost, p_actor, p_at,
      p_order_line_id => v_line.id, p_return_line_id => v_return_line_id);
  end loop;

  if not exists (select 1 from sales_order_line_status where sales_order_id = p_order_id and returnable > 0) then
    update sales_orders set status = 'returned' where id = p_order_id;
  end if;

  select * into a from return_amounts where return_id = v_return_id;
  perform post_journal('sales_return', format('İade, sipariş %s', p_order_id), p_actor, p_at,
    array['610', '191', '120'], array[a.net, a.vat, -a.gross],
    p_order_id => p_order_id, p_return_id => v_return_id);
  perform post_journal('return_stock', format('İade stok girişi, sipariş %s', p_order_id), p_actor, p_at,
    array['153', '621'], array[v_total_cost, -v_total_cost],
    p_order_id => p_order_id, p_return_id => v_return_id);
  perform post_journal('return_commission', format('Komisyon iadesi, sipariş %s', p_order_id), p_actor, p_at,
    array['320', '760', '191'], array[a.commission, -a.commission_net, -a.commission_vat],
    p_order_id => p_order_id, p_return_id => v_return_id);
  perform post_journal('return_shipping', format('Dönüş kargosu, sipariş %s', p_order_id), p_actor, p_at,
    array['760', '191', '320'], array[a.shipping_net, a.shipping_vat, -a.shipping_fee],
    p_order_id => p_order_id, p_return_id => v_return_id);

  -- Hasarlı gelen önce iade olarak girdi, şimdi hasar olarak çıkar.
  for v_item in
    select rl.id, rl.sales_order_line_id, rl.quantity, l.variant_id
      from return_lines rl join sales_order_lines l on l.id = rl.sales_order_line_id
     where rl.return_id = v_return_id and rl.is_damaged
     order by l.variant_id
  loop
    perform record_damage(v_item.variant_id, v_item.quantity, 'İadeden hasarlı geldi', p_actor, p_at,
      v_item.id, v_item.sales_order_line_id);
  end loop;
  return v_return_id;
end $$;

-- ----------------------------------------------------------- Bekleyen müşteri

-- Sıra tarihe göredir. is_ready: istediği adet geldi, haber verilebilir.
-- is_covered: önündekilerin hepsi alsa bile bu kişiye yetiyor. Önünde olup da gelenle zaten
-- karşılanamayan (daha çok isteyen) kişi hesaba katılmaz.
create view waitlist_queue as
select w.*, s.available,
       (w.status = 'waiting' and s.available >= w.quantity) as is_ready,
       (s.available >= w.quantity and s.available >=
         sum(w.quantity) filter (where w.quantity <= s.available)
           over (partition by w.variant_id order by w.created_at, w.id)) as is_covered
  from waitlist_entries w
  join variant_stock s on s.variant_id = w.variant_id
 where w.status in ('waiting', 'notified');

create function add_waitlist_entry(
  p_variant_id integer, p_customer_id integer, p_quantity integer, p_at timestamptz default now()
) returns integer
language plpgsql as $$
declare
  v_available integer;
  v_id integer;
begin
  select available into v_available from variant_stock where variant_id = p_variant_id;
  if v_available is null then
    raise exception 'Ürün bulunamadı.';
  elsif v_available >= p_quantity then
    raise exception 'Bu ürün stokta var (satılabilir % adet). Bekletmeden sipariş girin.', v_available;
  end if;
  insert into waitlist_entries (variant_id, customer_id, quantity, created_at)
  values (p_variant_id, p_customer_id, p_quantity, p_at) returning id into v_id;
  return v_id;
end $$;

create function notify_waitlist_entry(p_id integer, p_at timestamptz default now()) returns void
language plpgsql as $$
begin
  perform 1 from waitlist_entries where id = p_id and status = 'waiting' for update;
  if not found then
    raise exception 'Bu kişi artık bekleme durumunda değil.';
  end if;
  if not (select is_ready from waitlist_queue where id = p_id) then
    raise exception 'Bu kişinin istediği adet henüz gelmedi.';
  end if;
  update waitlist_entries set status = 'notified', notified_at = p_at where id = p_id;
end $$;

-- Bekleyen, kendi sitemizden bir siparişe döner. Sipariş aynı işlemde onaylanır ve ürün
-- ayrılır; başkası önce aldıysa hiçbir şey yazılmaz, kişi listede kalır.
create function convert_waitlist_entry(p_id integer, p_actor actor_role, p_at timestamptz default now())
returns integer
language plpgsql as $$
declare
  v_entry waitlist_entries;
  v_order_id integer;
begin
  select * into v_entry from waitlist_entries
   where id = p_id and status in ('waiting', 'notified') for update;
  if v_entry.id is null then
    raise exception 'Bu kayıt zaten kapanmış.';
  end if;
  v_order_id := create_sales_order(
    (select id from channels where not is_marketplace order by id limit 1),
    v_entry.customer_id,
    jsonb_build_array(jsonb_build_object('variant_id', v_entry.variant_id, 'quantity', v_entry.quantity)),
    p_actor, p_at);
  perform approve_sales_order(v_order_id, p_at);
  update waitlist_entries set status = 'ordered', sales_order_id = v_order_id where id = p_id;
  return v_order_id;
end $$;

create function cancel_waitlist_entry(p_id integer) returns void
language plpgsql as $$
begin
  update waitlist_entries set status = 'cancelled' where id = p_id and status in ('waiting', 'notified');
  if not found then
    raise exception 'Bu kayıt zaten kapanmış.';
  end if;
end $$;

-- Satılabilir adedi yeten varyantlardan rastgele biri. Önce numaraya göre dizilir;
-- böylece setseed ile aynı tohum her zaman aynı varyantı seçer.
create function random_variant(p_min_available integer, p_except integer[] default '{}') returns integer
language sql volatile as $$
  select variant_id
    from (select variant_id from variant_stock
           where available >= p_min_available and variant_id <> all (p_except)
           order by variant_id) s
   order by random() limit 1
$$;

create function random_customer() returns integer
language sql volatile as $$
  select id from (select id from customers order by id) c order by random() limit 1
$$;

-- "Örnek sipariş getir": pazaryerinden sipariş gelmiş gibi yapar.
create function create_sample_order(p_at timestamptz default now()) returns integer
language plpgsql as $$
declare
  v_variant_id integer := random_variant(1);
begin
  if v_variant_id is null then
    raise exception 'Satılabilir ürün kalmadı. Önce mal kabul yapın.';
  end if;
  return create_sales_order(
    (select id from (select id from channels where is_marketplace order by id) c order by random() limit 1),
    random_customer(),
    jsonb_build_array(jsonb_build_object('variant_id', v_variant_id, 'quantity', 1)),
    'system', p_at);
end $$;
