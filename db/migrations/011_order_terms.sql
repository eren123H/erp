-- Sipariş kendi satış fiyatı ve kesintisiyle gelebilir (TASARIM kural 11 ve 17).
-- Gelen bilgi yoksa üründeki ve kanaldaki kullanılır. Her durumda siparişe kopyalanır.

-- Kural 17: kendi sitemizde stopaj 0'dır. Stopajı yalnızca pazaryeri keser.
alter table channels add constraint own_site_no_withholding check (is_marketplace or withholding_rate = 0);

drop function create_sales_order(integer, integer, jsonb, actor_role, timestamptz);

-- p_lines: [{"variant_id": 1, "quantity": 1, "unit_price": "1980.00", "commission_rate": "18"}]
-- unit_price (KDV dahil) ve commission_rate isteğe bağlıdır; metin olarak gelir ki kuruş kaymasın.
create function create_sales_order(
  p_channel_id integer, p_customer_id integer, p_lines jsonb,
  p_actor actor_role, p_at timestamptz default now(), p_shipping_fee numeric default null
) returns integer
language plpgsql as $$
declare
  v_channel channels;
  v_order_id integer;
begin
  if jsonb_array_length(p_lines) = 0 then
    raise exception 'Siparişte en az bir ürün olmalı.';
  end if;
  if (select count(*) <> count(distinct variant_id)
        from jsonb_to_recordset(p_lines) as l(variant_id integer)) then
    raise exception 'Aynı ürün siparişte yalnızca bir kez yer alabilir.';
  end if;
  -- NaN karşılaştırmada her sayıdan büyük sayılır, bu yüzden üst sınıra takılır.
  if exists (select 1 from jsonb_to_recordset(p_lines) as l(unit_price numeric)
              where round(unit_price, 2) <= 0 or unit_price >= 1000000) then
    raise exception 'Satış fiyatı 0,01 ile 999.999,99 TL arasında olmalı.';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_lines) as l(commission_rate numeric)
              where commission_rate < 0 or commission_rate > 100) then
    raise exception 'Komisyon oranı 0 ile 100 arasında olmalı.';
  end if;
  if p_shipping_fee < 0 or p_shipping_fee >= 1000000 then
    raise exception 'Kargo bedeli 0 ile 999.999,99 TL arasında olmalı.';
  end if;

  -- Kanal bir kez okunur: tam o sırada oranı değişirse eski kargoyla yeni komisyon karışmasın.
  select * into v_channel from channels where id = p_channel_id;
  if v_channel.id is null then
    raise exception 'Satış kanalı bulunamadı.';
  end if;

  insert into sales_orders (channel_id, customer_id, shipping_fee, service_vat_rate, actor, created_at)
  values (v_channel.id, p_customer_id, coalesce(p_shipping_fee, v_channel.shipping_fee),
    v_channel.service_vat_rate, p_actor, p_at)
  returning id into v_order_id;

  insert into sales_order_lines (sales_order_id, variant_id, quantity, unit_price,
    vat_rate, commission_rate, withholding_rate)
  select v_order_id, l.variant_id, l.quantity, coalesce(l.unit_price, p.price), p.vat_rate,
         coalesce(l.commission_rate, v_channel.commission_rate), v_channel.withholding_rate
    from jsonb_to_recordset(p_lines) as l(variant_id integer, quantity integer,
           unit_price numeric, commission_rate numeric)
    left join product_variants v on v.id = l.variant_id
    left join products p on p.id = v.product_id;
  if (select sum(quantity * unit_price) from sales_order_lines where sales_order_id = v_order_id) > 100000000 then
    raise exception 'Bir siparişin toplamı 100.000.000 TL''yi geçemez.';
  end if;
  return v_order_id;
end $$;

-- 005'teki işlem aynı; yalnızca kendi sitesi tanımlı olmayan satıcıya ne yapacağı söylenir.
create or replace function convert_waitlist_entry(p_id integer, p_actor actor_role, p_at timestamptz default now())
returns integer
language plpgsql as $$
declare
  v_entry waitlist_entries;
  v_channel_id integer := (select id from channels where not is_marketplace order by id limit 1);
  v_order_id integer;
begin
  select * into v_entry from waitlist_entries
   where id = p_id and status in ('waiting', 'notified') for update;
  if v_entry.id is null then
    raise exception 'Bu kayıt zaten kapanmış.';
  end if;
  if v_channel_id is null then
    raise exception 'Önce kendi siteniz için bir satış kanalı açılmalı. Yönetici Ayarlar ekranından ekler.';
  end if;
  v_order_id := create_sales_order(
    v_channel_id,
    v_entry.customer_id,
    jsonb_build_array(jsonb_build_object('variant_id', v_entry.variant_id, 'quantity', v_entry.quantity)),
    p_actor, p_at);
  perform approve_sales_order(v_order_id, p_at);
  update waitlist_entries set status = 'ordered', sales_order_id = v_order_id where id = p_id;
  return v_order_id;
end $$;

-- Kesintisiz kanalda ya da değişimde hakediş 0 TL olabilir; o zaman fişi yoktur ama siparişin alacağını yine kapatır.
-- 006'daki görünüm fişe bağlı olduğu için bunu göstermiyordu. Sıra artık fiş numarasına değil zamana göredir.
create or replace view receivable_history as
with changes as (
  select e.sales_order_id, e.id as journal_entry_id, null::integer as payout_id,
         e.kind, e.occurred_at, sum(l.debit - l.credit) as change
    from journal_entries e
    join journal_lines l on l.journal_entry_id = e.id and l.account_code = '120'
   where e.sales_order_id is not null
   group by e.id
  union all
  select coalesce(l.sales_order_id, r.sales_order_id), e.id, p.id, 'payout', p.paid_at, -sum(l.gross)
    from payout_lines l
    join payouts p on p.id = l.payout_id
    left join journal_entries e on e.payout_id = p.id
    left join returns r on r.id = l.return_id
   group by coalesce(l.sales_order_id, r.sales_order_id), e.id, p.id
)
select *, sum(change) over running - change as before, sum(change) over running as after
  from changes
window running as (partition by sales_order_id order by occurred_at, journal_entry_id);
