-- Beş rapor. Ekrandaki "SQL'i göster" bu görünümlerin tanımını açar.

-- 1. Hangi kanal çok satıyor, hangisi gerçekten kazandırıyor?
create view report_channel_profit as
select c.name as channel,
       count(*)::integer as orders,
       sum(p.net_sales) as net_sales,
       sum(p.product_cost) as product_cost,
       sum(p.commission) as commission,
       sum(p.shipping) as shipping,
       sum(p.profit) as profit,
       round(100 * sum(p.profit) / nullif(sum(p.net_sales), 0), 1) as margin_percent,
       round(sum(p.profit) / count(*), 2) as profit_per_order
  from sales_order_profit p
  join sales_orders o on o.id = p.sales_order_id
  join channels c on c.id = o.channel_id
 group by c.name;

-- 2. Hangi numara bitiyor, hangisi rafta bekliyor?
create view report_variant_sales as
with sales as (
  select variant_id,
         -sum(quantity) as sold_total,
         -coalesce(sum(quantity) filter (where occurred_at > now() - interval '30 days'), 0) as sold_30_days,
         max(occurred_at) as last_sold_at
    from stock_movements
   where type = 'shipment'
   group by variant_id
)
select v.id as variant_id, p.name as product, v.color, v.size,
       coalesce(s.sold_total, 0)::integer as sold_total,
       coalesce(s.sold_30_days, 0)::integer as sold_30_days,
       st.on_hand, st.available,
       s.last_sold_at,
       -- Son 30 günün hızıyla satılırsa stok kaç gün yeter?
       floor(greatest(st.available, 0) * 30 / nullif(s.sold_30_days, 0))::integer as days_left
  from product_variants v
  join products p on p.id = v.product_id
  join variant_stock st on st.variant_id = v.id
  left join sales s on s.variant_id = v.id;

-- 3. Hangi ürün neden geri geliyor, bize kaça patlıyor?
create view report_returns as
with sold as (
  select v.product_id, -sum(m.quantity) as units
    from stock_movements m join product_variants v on v.id = m.variant_id
   where m.type = 'shipment'
   group by v.product_id
), order_units as (
  select sales_order_id, sum(quantity) as units from sales_order_lines group by sales_order_id
), return_units as (
  select return_id, sum(quantity) as units from return_lines group by return_id
), damage as (
  select return_line_id, -sum(total_cost) as cost
    from stock_movements where type = 'damage' group by return_line_id
), lines as (
  select v.product_id, r.reason, rl.quantity,
         -- Boşa giden kargo: gidişten bu ürünlere düşen pay + dönüş kargosu
         oa.shipping_net * rl.quantity / ou.units + ra.shipping_net * rl.quantity / ru.units as shipping_cost,
         coalesce(d.cost, 0) as damage_cost
    from return_lines rl
    join returns r on r.id = rl.return_id
    join return_amounts ra on ra.return_id = r.id
    join sales_order_amounts oa on oa.sales_order_id = r.sales_order_id
    join order_units ou on ou.sales_order_id = r.sales_order_id
    join return_units ru on ru.return_id = r.id
    join sales_order_lines sl on sl.id = rl.sales_order_line_id
    join product_variants v on v.id = sl.variant_id
    left join damage d on d.return_line_id = rl.id
)
select p.id as product_id, p.name as product, l.reason,
       s.units::integer as sold_units,
       sum(l.quantity)::integer as returned_units,
       round(100.0 * sum(l.quantity) / s.units, 1) as return_percent,
       round(sum(l.shipping_cost), 2) as shipping_cost,
       sum(l.damage_cost) as damage_cost,
       round(sum(l.shipping_cost), 2) + sum(l.damage_cost) as total_cost
  from lines l
  join products p on p.id = l.product_id
  join sold s on s.product_id = p.id
 group by p.id, p.name, l.reason, s.units;

-- 4. Depodaki malın değeri ne, neye sipariş vermek gerekiyor?
create view report_stock_value as
with incoming as (
  select variant_id, sum(remaining)::integer as quantity
    from purchase_order_line_status group by variant_id
)
select v.id as variant_id, p.id as product_id, p.name as product, v.color, v.size,
       s.on_hand, s.reserved, s.available,
       coalesce(i.quantity, 0) as incoming,
       v.reorder_level,
       s.average_cost, s.stock_value,
       s.available <= v.reorder_level as is_low,
       s.available + coalesce(i.quantity, 0) <= v.reorder_level as should_order
  from product_variants v
  join products p on p.id = v.product_id
  join variant_stock s on s.variant_id = v.id
  left join incoming i on i.variant_id = v.id;

-- 5. Pazaryerinin yatırması gereken ile yatırdığı tutuyor mu?
create view report_payout_check as
select p.id as payout_id, p.paid_at, c.name as channel,
       count(l.sales_order_id)::integer as orders,
       count(l.return_id)::integer as returns,
       sum(l.gross) as gross,
       sum(l.commission + l.shipping) as fees,
       sum(l.withholding) as withholding,
       p.expected_amount, p.paid_amount, p.difference
  from payouts p
  join channels c on c.id = p.channel_id
  join payout_lines l on l.payout_id = p.id
 group by p.id, c.name;
