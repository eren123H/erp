-- Satın alma: tedarikçi siparişi ve parça parça mal kabul.

create view purchase_order_line_status as
select l.*,
       coalesce(r.received, 0)::integer as received,
       (l.quantity - coalesce(r.received, 0))::integer as remaining
  from purchase_order_lines l
  left join (
    select purchase_order_line_id, sum(quantity) as received
      from goods_receipt_lines group by purchase_order_line_id
  ) r on r.purchase_order_line_id = l.id;

-- Siparişin durumu saklanmaz, gelen adetlerden çıkar.
create view purchase_order_summary as
select o.id, o.supplier_id, s.name as supplier, o.ordered_at,
       sum(l.quantity)::integer as ordered,
       sum(l.received)::integer as received,
       sum(l.remaining)::integer as remaining,
       case when sum(l.received) = 0 then 'open'
            when sum(l.remaining) > 0 then 'partial'
            else 'received' end as status,
       sum(l.quantity * l.unit_cost) as net_total
  from purchase_orders o
  join suppliers s on s.id = o.supplier_id
  join purchase_order_line_status l on l.purchase_order_id = o.id
 group by o.id, s.name;

-- p_lines: [{"variant_id": 1, "quantity": 20, "unit_cost": 1000}]
create function create_purchase_order(
  p_supplier_id integer, p_lines jsonb,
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

  insert into purchase_orders (supplier_id, ordered_at, actor)
  values (p_supplier_id, p_at, p_actor) returning id into v_order_id;

  insert into purchase_order_lines (purchase_order_id, variant_id, quantity, unit_cost, vat_rate)
  select v_order_id, l.variant_id, l.quantity, l.unit_cost, p.vat_rate
    from jsonb_to_recordset(p_lines) as l(variant_id integer, quantity integer, unit_cost numeric)
    left join product_variants v on v.id = l.variant_id
    left join products p on p.id = v.product_id;
  if (select sum(quantity * unit_cost) from purchase_order_lines where purchase_order_id = v_order_id) > 100000000 then
    raise exception 'Bir siparişin toplamı 100.000.000 TL''yi geçemez.';
  end if;
  return v_order_id;
end $$;

-- Mal kabul: adet, stok hareketi ve fiş tek işlemde.
-- p_lines: [{"line_id": 1, "quantity": 12}]
create function receive_goods(
  p_order_id integer, p_lines jsonb,
  p_actor actor_role, p_at timestamptz default now()
) returns integer
language plpgsql as $$
declare
  v_receipt_id integer;
  v_receipt_line_id integer;
  v_line record;
  v_cost numeric;
  v_net numeric := 0;
  v_vat numeric := 0;
begin
  -- Aynı siparişe iki kişi birden mal kabul yaparsa ikincisi bekler.
  perform 1 from purchase_orders where id = p_order_id for update;
  if not found then
    raise exception 'Satın alma siparişi bulunamadı.';
  end if;
  if not exists (select 1 from jsonb_to_recordset(p_lines) as i(quantity integer) where quantity > 0) then
    raise exception 'Gelen adedi en az bir ürün için girin.';
  end if;

  insert into goods_receipts (purchase_order_id, received_at, actor)
  values (p_order_id, p_at, p_actor) returning id into v_receipt_id;

  for v_line in
    select i.line_id, i.quantity as incoming, l.id, l.variant_id, l.unit_cost, l.vat_rate, l.remaining
      from jsonb_to_recordset(p_lines) as i(line_id integer, quantity integer)
      left join purchase_order_line_status l
        on l.id = i.line_id and l.purchase_order_id = p_order_id
     where i.quantity <> 0
     order by l.variant_id
  loop
    if v_line.id is null then
      raise exception 'Bu satır siparişte yok.';
    elsif v_line.incoming < 0 then
      raise exception 'Gelen adet eksi olamaz.';
    elsif v_line.incoming > v_line.remaining then
      raise exception '%: açık kalan % adet, girilen % adet.',
        variant_label(v_line.variant_id), v_line.remaining, v_line.incoming;
    end if;

    insert into goods_receipt_lines (goods_receipt_id, purchase_order_line_id, quantity)
    values (v_receipt_id, v_line.id, v_line.incoming) returning id into v_receipt_line_id;

    v_cost := round(v_line.incoming * v_line.unit_cost, 2);
    perform post_movement(v_line.variant_id, 'receipt', v_line.incoming, v_cost, p_actor, p_at,
      p_receipt_line_id => v_receipt_line_id);
    v_net := v_net + v_cost;
    v_vat := v_vat + round(v_cost * v_line.vat_rate / 100, 2);
  end loop;

  perform post_journal('receipt', format('Mal kabul, satın alma siparişi %s', p_order_id), p_actor, p_at,
    array['153', '191', '320'], array[v_net, v_vat, -(v_net + v_vat)],
    p_receipt_id => v_receipt_id);
  return v_receipt_id;
end $$;
