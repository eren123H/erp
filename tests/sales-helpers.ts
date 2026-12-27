import type { Db } from "./helpers";

/** TASARIM.md bölüm 6'daki kanal: komisyon %18, kargo 96, stopaj %1, hizmet KDV'si %20. */
export async function newChannel(
  db: Db,
  options: { commission?: number; withholding?: number; shipping?: number; marketplace?: boolean } = {},
) {
  return db.value<number>(
    `insert into channels (name, is_marketplace, commission_rate, withholding_rate, shipping_fee, service_vat_rate)
     values ('Kanal ' || left(gen_random_uuid()::text, 18), $1, $2, $3, $4, 20) returning id`,
    [options.marketplace ?? true, options.commission ?? 18, options.withholding ?? (options.marketplace === false ? 0 : 1), options.shipping ?? 96],
  );
}

export async function newCustomer(db: Db) {
  return db.value<number>("insert into customers (name, city) values ('Müşteri ' || gen_random_uuid(), 'İzmir') returning id");
}

export async function newSale(db: Db, channelId: number, lines: [variantId: number, quantity: number][]) {
  return db.value<number>("select create_sales_order($1, $2, $3, 'sales')", [
    channelId,
    await newCustomer(db),
    JSON.stringify(lines.map(([variant_id, quantity]) => ({ variant_id, quantity }))),
  ]);
}

export const approve = (db: Db, id: number) => db.rows("select approve_sales_order($1)", [id]);
export const ship = (db: Db, id: number) => db.rows("select ship_sales_order($1, 'warehouse')", [id]);
export const complete = (db: Db, id: number) => db.rows("select complete_sales_order($1)", [id]);
export const cancel = (db: Db, id: number) => db.rows("select cancel_sales_order($1)", [id]);

export async function sellAndShip(db: Db, channelId: number, lines: [number, number][]) {
  const id = await newSale(db, channelId, lines);
  await approve(db, id);
  await ship(db, id);
  return id;
}

/** Siparişteki bir ürünü iade alır. */
export async function giveBack(db: Db, orderId: number, variantId: number, quantity: number, damaged = false) {
  const lineId = await db.value("select id from sales_order_lines where sales_order_id = $1 and variant_id = $2", [orderId, variantId]);
  return db.value<number>("select register_return($1, 'size', $2, 'warehouse')", [
    orderId,
    JSON.stringify([{ line_id: lineId, quantity, is_damaged: damaged }]),
  ]);
}

export const status = (db: Db, id: number) => db.value("select status from sales_orders where id = $1", [id]);
export const profit = async (db: Db, id: number) =>
  (await db.rows<Record<string, string>>(
    "select net_sales, product_cost, commission, shipping, profit from sales_order_profit where sales_order_id = $1",
    [id],
  ))[0];
