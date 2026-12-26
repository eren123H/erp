-- Stok: görünümler ve hareket yazan fonksiyonlar.

-- Eldeki, ayrılan, satılabilir. Hiçbiri bir yerde saklanmaz, her seferinde hesaplanır.
create view variant_stock as
with on_hand as (
  select variant_id, sum(quantity)::integer as quantity, sum(total_cost) as value
    from stock_movements
   group by variant_id
), reserved as (
  select l.variant_id, sum(l.quantity)::integer as quantity
    from sales_order_lines l
    join sales_orders o on o.id = l.sales_order_id
   where o.status = 'approved'
   group by l.variant_id
)
select v.id as variant_id,
       coalesce(h.quantity, 0) as on_hand,
       coalesce(r.quantity, 0) as reserved,
       coalesce(h.quantity, 0) - coalesce(r.quantity, 0) as available,
       coalesce(h.value, 0.00) as stock_value,
       round(h.value / nullif(h.quantity, 0), 2) as average_cost
  from product_variants v
  left join on_hand h on h.variant_id = v.id
  left join reserved r on r.variant_id = v.id;

-- Her hareketin öncesi ve sonrası. "Eldeki 6 → 5" buradan gelir.
create view movement_history as
select m.*,
       (sum(quantity) over running - quantity)::integer as on_hand_before,
       (sum(quantity) over running)::integer as on_hand_after
  from stock_movements m
window running as (partition by variant_id order by id);

create function variant_label(p_variant_id integer) returns text
language sql stable as $$
  select format('%s, %s, %s', p.name, v.color, v.size)
    from product_variants v join products p on p.id = v.product_id
   where v.id = p_variant_id
$$;

-- Fiş yazar. Tutar artıysa borç, eksiyse alacak satırı olur; sıfırlar atlanır.
--   post_journal('sale', ..., array['120','600','391'], array[2200, -2000, -200])
create function post_journal(
  p_kind journal_kind,
  p_description text,
  p_actor actor_role,
  p_at timestamptz,
  p_accounts text[],
  p_amounts numeric[],
  p_movement_id integer default null,
  p_receipt_id integer default null,
  p_order_id integer default null,
  p_return_id integer default null,
  p_payout_id integer default null
) returns integer
language plpgsql as $$
declare
  v_entry_id integer;
begin
  if not exists (select 1 from unnest(p_amounts) as amount where amount <> 0) then
    return null;
  end if;

  insert into journal_entries (kind, description, occurred_at, actor,
    stock_movement_id, goods_receipt_id, sales_order_id, return_id, payout_id)
  values (p_kind, p_description, p_at, p_actor,
    p_movement_id, p_receipt_id, p_order_id, p_return_id, p_payout_id)
  returning id into v_entry_id;

  insert into journal_lines (journal_entry_id, account_code, debit, credit)
  select v_entry_id, account, greatest(amount, 0), greatest(-amount, 0)
    from unnest(p_accounts, p_amounts) with ordinality as t(account, amount, position)
   where amount <> 0
   order by (amount < 0), position;

  return v_entry_id;
end $$;

-- Stoka hareket yazan tek yer. Maliyet kuralı da burada:
--   giren mal kendi maliyetiyle girer, çıkan mal o anki ortalama maliyetle çıkar.
-- Tek istisna ters kayıttır: düzelttiği hareketin tutarını aynen geri alır.
create function post_movement(
  p_variant_id integer,
  p_type movement_type,
  p_quantity integer,
  p_cost numeric,                -- girişte malın değeri; çıkışta yalnızca ters kayıtta dolu
  p_actor actor_role,
  p_at timestamptz,
  p_note text default null,
  p_receipt_line_id integer default null,
  p_order_line_id integer default null,
  p_return_line_id integer default null,
  p_reverses_id integer default null
) returns stock_movements
language plpgsql as $$
declare
  v_stock variant_stock;
  v_cost numeric;
  v_movement stock_movements;
begin
  perform 1 from product_variants where id = p_variant_id for no key update;
  if not found then
    raise exception 'Ürün bulunamadı.';
  end if;

  if p_quantity > 0 then
    v_cost := p_cost;
  else
    select * into v_stock from variant_stock where variant_id = p_variant_id;
    v_cost := case
      -- Yetmiyorsa tutar önemsiz: aşağıdaki INSERT'i stok koruması reddeder.
      when v_stock.on_hand < -p_quantity then 0
      -- Son kalanlar kalan değerin tamamıyla çıkar, kuruş artmaz.
      when v_stock.on_hand = -p_quantity then -v_stock.stock_value
      -- Rafta kalan malın değeri sıfıra inecekse ters kayıt da ortalamayla çıkar.
      when v_stock.stock_value + p_cost > 0 then p_cost
      else round(v_stock.stock_value * p_quantity / v_stock.on_hand, 2)
    end;
  end if;

  insert into stock_movements (variant_id, type, quantity, total_cost, note, actor, occurred_at,
    goods_receipt_line_id, sales_order_line_id, return_line_id, reverses_id)
  values (p_variant_id, p_type, p_quantity, v_cost, nullif(trim(p_note), ''), p_actor, p_at,
    p_receipt_line_id, p_order_line_id, p_return_line_id, p_reverses_id)
  returning * into v_movement;
  return v_movement;
end $$;

-- Açılış stoku: 153 Ticari Mallar / 500 Sermaye
create function record_opening(
  p_variant_id integer, p_quantity integer, p_unit_cost numeric,
  p_actor actor_role, p_at timestamptz default now()
) returns integer
language plpgsql as $$
declare
  v_movement stock_movements;
begin
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Açılış adedi sıfırdan büyük olmalı.';
  elsif p_unit_cost is null or p_unit_cost <= 0 or p_unit_cost >= 1000000 then
    raise exception 'Birim maliyet sıfırdan büyük, bir milyon TL''den az olmalı.';
  end if;
  perform 1 from product_variants where id = p_variant_id for no key update;
  if exists (select 1 from stock_movements where variant_id = p_variant_id) then
    raise exception 'Bu ürünün hareketi var; açılış stoku yalnızca ilk kayıt olabilir.';
  end if;
  v_movement := post_movement(p_variant_id, 'opening', p_quantity,
    round(p_quantity * p_unit_cost, 2), p_actor, p_at);
  perform post_journal('opening', 'Açılış stoku: ' || variant_label(p_variant_id), p_actor, p_at,
    array['153', '500'], array[v_movement.total_cost, -v_movement.total_cost],
    p_movement_id => v_movement.id);
  return v_movement.id;
end $$;

-- Sayım ve hasar fişi. Eksik 197'ye, fazla 397'ye, hasar 689'a gider.
-- Ters kayıt, düzelttiği hareketle aynı karşı hesabı kullanır.
create function post_adjustment_journal(p_movement stock_movements, p_original_quantity integer)
returns void
language sql as $$
  select post_journal(
    p_movement.type::text::journal_kind,
    case when p_movement.reverses_id is not null then 'Ters kayıt: '
         when p_movement.type = 'damage' then 'Hasar: '
         when p_original_quantity < 0 then 'Sayım eksiği: '
         else 'Sayım fazlası: ' end || variant_label(p_movement.variant_id),
    p_movement.actor, p_movement.occurred_at,
    array['153', case when p_movement.type = 'damage' then '689'
                      when p_original_quantity < 0 then '197'
                      else '397' end],
    array[p_movement.total_cost, -p_movement.total_cost],
    p_movement_id => p_movement.id,
    -- İadeden gelen hasarda fiş siparişe ve iadeye de bağlanır.
    p_order_id => (select sales_order_id from sales_order_lines where id = p_movement.sales_order_line_id),
    p_return_id => (select return_id from return_lines where id = p_movement.return_line_id))
$$;

-- Sayım: kullanıcı raftaki adedi girer, farkı program bulur. Fark yoksa null döner.
create function record_count(
  p_variant_id integer, p_counted integer, p_note text,
  p_actor actor_role, p_at timestamptz default now()
) returns integer
language plpgsql as $$
declare
  v_stock variant_stock;
  v_difference integer;
  v_cost numeric;
  v_movement stock_movements;
begin
  if p_counted is null or p_counted not between 0 and 100000 then
    raise exception 'Sayılan adet 0 ile 100.000 arasında olmalı.';
  end if;
  perform 1 from product_variants where id = p_variant_id for no key update;
  select * into v_stock from variant_stock where variant_id = p_variant_id;
  if v_stock.variant_id is null then
    raise exception 'Ürün bulunamadı.';
  end if;
  v_difference := p_counted - v_stock.on_hand;
  if v_difference = 0 then
    return null;
  end if;

  if v_difference > 0 then
    if v_stock.on_hand > 0 then
      v_cost := round(v_stock.stock_value * v_difference / v_stock.on_hand, 2);
    else
      -- Rafta hiç yoktu: son hareketin birim maliyeti kullanılır.
      select round(total_cost / quantity * v_difference, 2) into v_cost
        from stock_movements where variant_id = p_variant_id order by id desc limit 1;
    end if;
    if v_cost is null then
      raise exception 'Bu ürünün maliyeti bilinmiyor. Önce mal kabul yapın ya da açılış stoku girin.';
    end if;
  end if;

  v_movement := post_movement(p_variant_id, 'count', v_difference, v_cost, p_actor, p_at, p_note);
  perform post_adjustment_journal(v_movement, v_movement.quantity);
  return v_movement.id;
end $$;

create function record_damage(
  p_variant_id integer, p_quantity integer, p_note text,
  p_actor actor_role, p_at timestamptz default now(),
  p_return_line_id integer default null, p_order_line_id integer default null
) returns integer
language plpgsql as $$
declare
  v_movement stock_movements;
begin
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Hasarlı adet sıfırdan büyük olmalı.';
  end if;
  v_movement := post_movement(p_variant_id, 'damage', -p_quantity, null, p_actor, p_at, p_note,
    p_order_line_id => p_order_line_id, p_return_line_id => p_return_line_id);
  perform post_adjustment_journal(v_movement, v_movement.quantity);
  return v_movement.id;
end $$;

-- Elle girilen sayım ya da hasar kaydını ters hareketle düzeltir.
create function reverse_movement(
  p_movement_id integer, p_actor actor_role, p_at timestamptz default now()
) returns integer
language plpgsql as $$
declare
  v_original stock_movements;
  v_movement stock_movements;
begin
  select * into v_original from stock_movements where id = p_movement_id;
  if v_original.id is null then
    raise exception 'Hareket bulunamadı.';
  end if;
  if v_original.type not in ('count', 'damage') or v_original.reverses_id is not null
     or v_original.return_line_id is not null then
    raise exception 'Bu hareket buradan geri alınamaz. Yalnızca elle girilen sayım ve hasar geri alınır.';
  end if;
  perform 1 from product_variants where id = v_original.variant_id for no key update;
  if exists (select 1 from stock_movements where reverses_id = p_movement_id) then
    raise exception 'Bu hareket zaten geri alınmış.';
  end if;

  v_movement := post_movement(v_original.variant_id, v_original.type, -v_original.quantity,
    -v_original.total_cost, p_actor, p_at, format('%s numaralı hareketin ters kaydı', p_movement_id),
    p_reverses_id => p_movement_id);
  perform post_adjustment_journal(v_movement, v_original.quantity);
  return v_movement.id;
end $$;
