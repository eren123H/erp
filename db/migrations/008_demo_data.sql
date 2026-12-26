-- Demo verisi. Tamamı uydurmadır; gerçek marka, firma ve kişi yoktur.
-- Son 90 günün her günü sırayla oynatılır ve ekranların kullandığı fonksiyonlar
-- çağrılır. Bu yüzden demo verisi de stok, maliyet ve fiş kurallarına uyar.

create function seed_demo() returns void
language plpgsql as $$
declare
  c_days constant integer := 90;
  v_first_day date := (now() at time zone 'Europe/Istanbul')::date - c_days;
  v_day integer;
  v_clock timestamptz;
  v_id integer;
  v_order record;
  v_line record;
  v_variant integer;
  v_channel integer;
  v_lines jsonb;
  v_expected numeric;
  v_short_paid boolean := false;
  v_krampon_42 integer;
  v_krampon_44 integer;
  v_running_43 integer;
  v_scripted integer[];
  v_marketplace_a integer;
begin
  perform setseed(0.42);

  insert into channels (name, is_marketplace, commission_rate, withholding_rate, shipping_fee, service_vat_rate) values
    ('Kendi sitemiz', false, 3, 0, 114, 20),
    ('Pazaryeri A', true, 18, 1, 96, 20),
    ('Pazaryeri B', true, 21.5, 1, 84, 20);
  select id into v_marketplace_a from channels where name = 'Pazaryeri A';

  insert into suppliers (name) values
    ('Kuşluk Ayakkabı İmalat'), ('Telaş Tekstil'), ('Zıpzıp Top Sanayi');

  insert into customers (name, city)
  select format('%s %s.', first_name, initial), city from (values
    ('Elif','K','İzmir'), ('Mert','A','Ankara'), ('Zeynep','T','Bursa'), ('Can','Y','İstanbul'),
    ('Derya','S','Antalya'), ('Kerem','D','İstanbul'), ('Selin','B','Eskişehir'), ('Onur','G','Adana'),
    ('Buse','Ç','Kocaeli'), ('Emre','Ö','İstanbul'), ('Gizem','U','Mersin'), ('Tolga','P','Samsun'),
    ('Nehir','E','Ankara'), ('Barış','M','Trabzon'), ('İpek','Ş','İzmir'), ('Kaan','V','Konya'),
    ('Aslı','N','Muğla'), ('Umut','H','Gaziantep'), ('Ceren','İ','Denizli'), ('Deniz','L','Çanakkale'),
    ('Yağmur','R','Balıkesir'), ('Efe','C','Kayseri'), ('Melis','F','İstanbul'), ('Ozan','Z','Tekirdağ')
  ) as t(first_name, initial, city);

  -- Yalnızca bu fonksiyonun kullandığı plan: alış fiyatı, tedarikçi, satış ağırlığı.
  create temporary table demo_plan on commit drop as
  select * from (values
    ('Çim saha kramponu',     'Ayakkabı', 2200, 10, 1100, 1, 5, array['Siyah','Beyaz'],      array['40','41','42','43','44']),
    ('Halı saha ayakkabısı',  'Ayakkabı', 1850, 10,  910, 1, 5, array['Lacivert','Turuncu'], array['40','41','42','43','44']),
    ('Koşu ayakkabısı',       'Ayakkabı', 2750, 10, 1380, 1, 4, array['Gri','Siyah'],        array['38','39','40','41','42','43']),
    ('Salon ayakkabısı',      'Ayakkabı', 1950, 10,  980, 1, 2, array['Beyaz'],              array['40','41','42','43','44']),
    ('Antrenman tişörtü',     'Giyim',     490, 10,  190, 2, 6, array['Siyah','Beyaz'],      array['S','M','L','XL']),
    ('Eşofman altı',          'Giyim',     890, 10,  380, 2, 4, array['Siyah','Gri'],        array['S','M','L','XL']),
    ('Yağmurluk',             'Giyim',    1450, 10,  640, 2, 2, array['Lacivert'],           array['S','M','L','XL']),
    ('Futbol şortu',          'Giyim',     420, 10,  165, 2, 3, array['Siyah'],              array['S','M','L','XL']),
    ('Tozluk',                'Giyim',     180, 10,   62, 2, 3, array['Siyah','Beyaz'],      array['38-42','43-46']),
    ('Futbol topu',           'Ekipman',   750, 20,  320, 3, 5, array['Beyaz'],              array['4 numara','5 numara']),
    ('Basketbol topu',        'Ekipman',   980, 20,  430, 3, 2, array['Turuncu'],            array['6 numara','7 numara'])
  ) as t(name, category, price, vat_rate, cost, supplier_id, weight, colors, sizes);

  insert into products (name, category, price, vat_rate)
  select name, category, price, vat_rate from demo_plan;

  insert into product_variants (product_id, color, size, reorder_level)
  select p.id, color, size, case when d.category = 'Ayakkabı' then 2 else 4 end
    from demo_plan d join products p on p.name = d.name,
         unnest(d.colors) with ordinality as c(color, color_order),
         unnest(d.sizes) with ordinality as s(size, size_order)
   order by p.id, color_order, size_order;

  select v.id into v_krampon_42 from product_variants v join products p on p.id = v.product_id
   where p.name = 'Çim saha kramponu' and v.color = 'Siyah' and v.size = '42';
  select v.id into v_krampon_44 from product_variants v join products p on p.id = v.product_id
   where p.name = 'Çim saha kramponu' and v.color = 'Siyah' and v.size = '44';
  select v.id into v_running_43 from product_variants v join products p on p.id = v.product_id
   where p.name = 'Koşu ayakkabısı' and v.color = 'Gri' and v.size = '43';
  v_scripted := array[v_krampon_42, v_krampon_44, v_running_43];

  -- İlk gün: açılış stokları
  v_clock := (v_first_day + time '09:00') at time zone 'Europe/Istanbul';
  for v_line in
    select v.id, d.cost, d.category from product_variants v
      join products p on p.id = v.product_id join demo_plan d on d.name = p.name
     where v.id <> all (v_scripted) order by v.id
  loop
    perform record_opening(v_line.id,
      (case when v_line.category = 'Ayakkabı' then 3 else 6 end) + floor(random() * 4)::integer,
      v_line.cost, 'admin', v_clock);
  end loop;

  -- Örnek siparişin kramponu: 4 × 1.000 ve 4 × 1.200, ortalaması 1.100.
  perform record_opening(v_krampon_42, 4, 1000, 'admin', v_clock);
  perform record_opening(v_krampon_44, 2, 1100, 'admin', v_clock);
  v_id := create_purchase_order(1, jsonb_build_array(
    jsonb_build_object('variant_id', v_krampon_42, 'quantity', 4, 'unit_cost', 1200)), 'admin', v_clock);
  perform receive_goods(v_id, (select jsonb_agg(jsonb_build_object('line_id', id, 'quantity', quantity))
    from purchase_order_lines where purchase_order_id = v_id), 'warehouse', v_clock + interval '5 hours');

  for v_day in 1 .. c_days - 1 loop
    -- 09:30 Yoldaki mallar gelir (siparişten 3 gün sonra)
    v_clock := (v_first_day + v_day + time '09:30') at time zone 'Europe/Istanbul';
    for v_order in
      select id from purchase_order_summary
       where remaining > 0 and ordered_at < v_clock - interval '2 days 12 hours' order by id
    loop
      perform receive_goods(v_order.id, (select jsonb_agg(jsonb_build_object('line_id', id, 'quantity', remaining))
        from purchase_order_line_status where purchase_order_id = v_order.id), 'warehouse', v_clock);
      v_clock := v_clock + interval '20 minutes';
    end loop;

    -- 11:00 İki gün önce kargolananlar teslim edilir
    v_clock := (v_first_day + v_day + time '11:00') at time zone 'Europe/Istanbul';
    for v_order in
      select id from sales_orders where status = 'shipped' and shipped_at < v_clock - interval '1 day 12 hours' order by id
    loop
      perform complete_sales_order(v_order.id, v_clock);
      v_clock := v_clock + interval '3 minutes';
    end loop;

    -- 12:30 Teslimden 4 gün sonra bazı siparişler geri gelir (senaryolu olanlar hariç)
    v_clock := (v_first_day + v_day + time '12:30') at time zone 'Europe/Istanbul';
    for v_order in
      select o.id, max(p.category) as category
        from sales_orders o join sales_order_lines l on l.sales_order_id = o.id
        join product_variants v on v.id = l.variant_id join products p on p.id = v.product_id
       where o.status = 'completed' and o.id not in (1005, 1012, 1020, 1042, 1051)
         and o.completed_at::date = (v_clock - interval '4 days')::date
       group by o.id order by o.id
    loop
      if random() < (case v_order.category when 'Ayakkabı' then 0.17 when 'Giyim' then 0.11 else 0.04 end) then
        perform register_return(v_order.id,
          (case when random() < 0.5 and v_order.category <> 'Ekipman' then 'size'
                when random() < 0.4 then 'defect'
                when random() < 0.7 then 'changed_mind'
                else 'wrong_item' end)::return_reason,
          (select jsonb_agg(jsonb_build_object('line_id', id, 'quantity', quantity, 'is_damaged', random() < 0.2))
             from (select id, quantity from sales_order_lines where sales_order_id = v_order.id order by id) l),
          'warehouse', v_clock);
        v_clock := v_clock + interval '10 minutes';
      end if;
    end loop;

    -- 13:30 Haftada bir hakediş yatar. Pazaryeri B bir keresinde 240 TL eksik yatırır.
    v_clock := (v_first_day + v_day + time '13:30') at time zone 'Europe/Istanbul';
    if v_day % 7 = 2 then
      for v_order in select channel_id, expected from payout_due where expected > 0 order by channel_id loop
        v_expected := v_order.expected;
        if v_day > 60 and not v_short_paid and v_order.expected > 2000
           and v_order.channel_id = (select id from channels where name = 'Pazaryeri B') then
          v_expected := v_expected - 240;
          v_short_paid := true;
        end if;
        perform create_payout(v_order.channel_id, v_expected, v_order.expected, 'accounting', v_clock);
        v_clock := v_clock + interval '10 minutes';
      end loop;
    end if;

    -- 14:30 Dünün onaylı siparişleri kargolanır
    v_clock := (v_first_day + v_day + time '14:30') at time zone 'Europe/Istanbul';
    for v_order in select id from sales_orders where status = 'approved' order by id loop
      perform ship_sales_order(v_order.id, 'warehouse', v_clock);
      v_clock := v_clock + interval '4 minutes';
    end loop;

    -- 17:00 Ara sıra sayım ve hasar
    v_clock := (v_first_day + v_day + time '17:00') at time zone 'Europe/Istanbul';
    if v_day % 13 = 6 then
      v_variant := random_variant(4, v_scripted);
      perform record_count(v_variant, (select on_hand - 1 from variant_stock where variant_id = v_variant),
        'Aylık raf sayımı', 'warehouse', v_clock);
    elsif v_day % 17 = 9 then
      v_id := record_damage(random_variant(4, v_scripted), 1, 'Kutusu ezilmiş', 'warehouse', v_clock);
      if v_day > 50 and v_day < 70 then
        perform reverse_movement(v_id, 'warehouse', v_clock + interval '25 minutes');
      end if;
    end if;

    -- 18:00 On günde bir azalan ürünlere sipariş verilir. Alış fiyatı yavaş yavaş artar.
    v_clock := (v_first_day + v_day + time '18:00') at time zone 'Europe/Istanbul';
    if v_day % 10 = 4 and v_day < c_days - 20 then
      for v_order in select id from suppliers order by id loop
        select jsonb_agg(jsonb_build_object('variant_id', s.variant_id,
                 'quantity', case when d.category = 'Ayakkabı' then 6 else 10 end,
                 'unit_cost', round(d.cost * (1 + 0.0009 * v_day))) order by s.variant_id)
          into v_lines
          from variant_stock s
          join product_variants v on v.id = s.variant_id
          join products p on p.id = v.product_id
          join demo_plan d on d.name = p.name
         where d.supplier_id = v_order.id and s.available <= v.reorder_level + 1
           and s.variant_id <> all (v_scripted);
        if v_lines is not null then
          perform create_purchase_order(v_order.id, v_lines, 'admin', v_clock);
        end if;
      end loop;
    end if;

    -- Günün siparişleri
    v_clock := (v_first_day + v_day + time '10:00') at time zone 'Europe/Istanbul';
    for i in 1 .. 2 + floor(random() * 2.4)::integer loop
      v_clock := v_clock + make_interval(mins => 15 + floor(random() * 130)::integer);
      v_id := coalesce((select max(id) from sales_orders), 1000) + 1;

      if v_id in (1005, 1012, 1042) then
        -- 1042: TASARIM.md bölüm 6'daki örnek sipariş
        v_channel := v_marketplace_a;
        v_lines := jsonb_build_array(jsonb_build_object('variant_id', v_krampon_42, 'quantity', 1));
      elsif v_id in (1020, 1051) then
        v_channel := 1;
        v_lines := jsonb_build_array(jsonb_build_object('variant_id', v_krampon_44, 'quantity', 1));
      else
        v_channel := case when random() < 0.45 then 2 when random() < 0.62 then 3 else 1 end;
        -- Çok satan ürün ve orta bedenler daha sık seçilir.
        select variant_id into v_variant from (
          select s.variant_id, d.weight * case when v.size in ('41','42','43','M','L') then 3 else 1 end as weight
            from variant_stock s join product_variants v on v.id = s.variant_id
            join products p on p.id = v.product_id join demo_plan d on d.name = p.name
           where s.available > 0 and s.variant_id <> all (v_scripted)
           order by s.variant_id) c
         order by -ln(1 - random()) / weight limit 1;
        v_lines := jsonb_build_array(jsonb_build_object('variant_id', v_variant, 'quantity', 1));
        if random() < 0.25 then
          v_lines := v_lines || jsonb_build_object('variant_id', random_variant(3, v_scripted || v_variant), 'quantity', 1);
        end if;
      end if;

      v_id := create_sales_order(v_channel, random_customer(), v_lines,
        case when v_channel = 1 then 'sales'::actor_role else 'system' end, v_clock);
      if v_id % 29 = 0 then
        perform cancel_sales_order(v_id, v_clock + interval '40 minutes');
      elsif v_day < c_days - 1 or i <= 2 then
        perform approve_sales_order(v_id, v_clock + interval '12 minutes');
      end if;
    end loop;

    -- Son günlere yakın: bekleyen müşteriler ve açık satın alma siparişleri
    if v_day = c_days - 9 then
      perform add_waitlist_entry(v_running_43, 5, 1, v_clock);
      perform add_waitlist_entry(v_krampon_44, 2, 1, v_clock + interval '5 minutes');
    elsif v_day = c_days - 7 then
      perform add_waitlist_entry(v_running_43, 14, 1, v_clock);
      perform add_waitlist_entry(v_krampon_44, 9, 1, v_clock + interval '5 minutes');
    elsif v_day = c_days - 5 then
      perform add_waitlist_entry(v_krampon_44, 17, 2, v_clock);
    end if;
  end loop;

  -- Dün: 20 adetlik siparişin 12'si geldi, 8 açık. Koşu ayakkabısı bekleyenlere haber verilebilir.
  v_clock := (v_first_day + c_days - 1 + time '16:10') at time zone 'Europe/Istanbul';
  v_id := create_purchase_order(1, jsonb_build_array(
    jsonb_build_object('variant_id', v_running_43, 'quantity', 20, 'unit_cost', 1450)), 'admin',
    v_clock - interval '3 days');
  perform receive_goods(v_id, (select jsonb_agg(jsonb_build_object('line_id', id, 'quantity', 12))
    from purchase_order_lines where purchase_order_id = v_id), 'warehouse', v_clock);

  -- Yolda: gelince bekleyen 3 kişi haber verilecekler listesine çıkar.
  perform create_purchase_order(1, jsonb_build_array(
    jsonb_build_object('variant_id', v_krampon_44, 'quantity', 6, 'unit_cost', 1180),
    jsonb_build_object('variant_id', v_krampon_42, 'quantity', 6, 'unit_cost', 1180)), 'admin',
    v_clock - interval '1 day');

  -- Onay bekleyen siparişler
  v_clock := (v_first_day + c_days - 1 + time '21:00') at time zone 'Europe/Istanbul';
  perform create_sales_order(v_marketplace_a, 3,
    jsonb_build_array(jsonb_build_object('variant_id', v_krampon_42, 'quantity', 1)), 'system', v_clock);
  for i in 1 .. 3 loop
    perform create_sample_order(v_clock + make_interval(mins => 17 * i));
  end loop;
end $$;

-- Her gece çağrılır: herkese açık demoda yazılan her şeyi siler, baştan kurar.
-- Tek işlemdir; o sırada bakan biri ya eski ya yeni hali görür. Aynı anda işlem yapan biriyle
-- karşılıklı kilitlenirse PostgreSQL birini iptal eder; çağıran yeniden dener (api/cron/reset).
create function reset_demo() returns void
language plpgsql as $$
begin
  perform set_config('erp.demo_reset', 'on', true);
  -- Tablolar yazıldığı sırayla kilitlenir. Siparişler başta: kargolama ve mal kabul de
  -- önce siparişi, sonra ürünü kilitler.
  truncate waitlist_entries, sales_orders, purchase_orders, channels, customers, suppliers, products,
    product_variants, sales_order_lines, purchase_order_lines, goods_receipts, goods_receipt_lines,
    returns, return_lines, payouts, payout_lines, stock_movements, journal_entries, journal_lines
    restart identity;
  perform set_config('erp.demo_reset', 'off', true);
  perform seed_demo();
end $$;
