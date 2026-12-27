-- Yanlış yazılan açılış da ters kayıtla düzelir (TASARIM kural 2). Dosyayla yüzlerce açılış
-- birden geldiği için yanlış maliyet artık daha olası; geri alınınca doğrusu yeniden yazılır.

alter table stock_movements drop constraint stock_movements_check1;
alter table stock_movements add constraint stock_movements_direction check (case type
  when 'opening' then quantity > 0 or reverses_id is not null
  when 'receipt' then quantity > 0
  when 'return' then quantity > 0
  when 'shipment' then quantity < 0
  when 'damage' then quantity < 0 or reverses_id is not null
  else true
end);

-- Hâlâ geçerli hareketler: ne geri alınmış ne de bir başkasını geri alıyor.
create view active_movements as
select m.*
  from stock_movements m
 where m.reverses_id is null
   and not exists (select 1 from stock_movements r where r.reverses_id = m.id);

-- 003'teki işlem aynı; yalnızca geri alınmış açılış engel sayılmaz.
create or replace function record_opening(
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
  if exists (select 1 from active_movements where variant_id = p_variant_id) then
    raise exception 'Bu ürünün hareketi var; açılış stoku yalnızca ilk kayıt olabilir.';
  end if;
  v_movement := post_movement(p_variant_id, 'opening', p_quantity,
    round(p_quantity * p_unit_cost, 2), p_actor, p_at);
  perform post_journal('opening', 'Açılış stoku: ' || variant_label(p_variant_id), p_actor, p_at,
    array['153', '500'], array[v_movement.total_cost, -v_movement.total_cost],
    p_movement_id => v_movement.id);
  return v_movement.id;
end $$;

-- 003'teki işlem aynı; yalnızca geri alınmış hareketin maliyeti kullanılmaz.
create or replace function record_count(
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
      -- Rafta hiç yoktu: son geçerli hareketin birim maliyeti kullanılır.
      select round(total_cost / quantity * v_difference, 2) into v_cost
        from active_movements where variant_id = p_variant_id order by id desc limit 1;
    end if;
    if v_cost is null then
      raise exception 'Bu ürünün maliyeti bilinmiyor. Önce mal kabul yapın ya da açılış stoku girin.';
    end if;
  end if;

  v_movement := post_movement(p_variant_id, 'count', v_difference, v_cost, p_actor, p_at, p_note);
  perform post_adjustment_journal(v_movement, v_movement.quantity);
  return v_movement.id;
end $$;

-- Açılışın ters kaydı da düzelttiği fişle aynı karşı hesabı (500) kullanır.
create or replace function post_adjustment_journal(p_movement stock_movements, p_original_quantity integer)
returns void
language sql as $$
  select post_journal(
    p_movement.type::text::journal_kind,
    case when p_movement.reverses_id is not null then 'Ters kayıt: '
         when p_movement.type = 'damage' then 'Hasar: '
         when p_original_quantity < 0 then 'Sayım eksiği: '
         else 'Sayım fazlası: ' end || variant_label(p_movement.variant_id),
    p_movement.actor, p_movement.occurred_at,
    array['153', case when p_movement.type = 'opening' then '500'
                      when p_movement.type = 'damage' then '689'
                      when p_original_quantity < 0 then '197'
                      else '397' end],
    array[p_movement.total_cost, -p_movement.total_cost],
    p_movement_id => p_movement.id,
    -- İadeden gelen hasarda fiş siparişe ve iadeye de bağlanır.
    p_order_id => (select sales_order_id from sales_order_lines where id = p_movement.sales_order_line_id),
    p_return_id => (select return_id from return_lines where id = p_movement.return_line_id))
$$;

create or replace function reverse_movement(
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
  if v_original.type not in ('opening', 'count', 'damage') or v_original.reverses_id is not null
     or v_original.return_line_id is not null then
    raise exception 'Bu hareket buradan geri alınamaz. Yalnızca açılış, sayım ve elle girilen hasar geri alınır.';
  end if;
  perform 1 from product_variants where id = v_original.variant_id for no key update;
  if exists (select 1 from stock_movements where reverses_id = p_movement_id) then
    raise exception 'Bu hareket zaten geri alınmış.';
  end if;
  -- Sonraki hareketler maliyetini açılıştan aldı; onlar dururken açılış çekilemez.
  if v_original.type = 'opening' and exists (
       select 1 from active_movements where variant_id = v_original.variant_id and id <> p_movement_id) then
    raise exception 'Bu üründe açılıştan sonra başka hareket var. Sayım ve hasarsa önce onları geri alın; mal girip çıktıysa açılış artık geri alınamaz.';
  end if;

  v_movement := post_movement(v_original.variant_id, v_original.type, -v_original.quantity,
    -v_original.total_cost, p_actor, p_at, format('%s numaralı hareketin ters kaydı', p_movement_id),
    p_reverses_id => p_movement_id);
  perform post_adjustment_journal(v_movement, v_original.quantity);
  return v_movement.id;
end $$;
