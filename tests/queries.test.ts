import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { lastPage, param } from "@/lib/params";
import { getPayout, getTrialBalanceCheck } from "@/lib/queries/accounting";
import { getProduct, listMovements } from "@/lib/queries/products";
import { listPurchaseOrderLines, listPurchaseOrders } from "@/lib/queries/purchasing";
import { listStock, reportsFor } from "@/lib/queries/reports";
import { listReadyForPurchaseOrder, listWaitlist } from "@/lib/queries/sales";
import { newVariant, openStock, testDb } from "./helpers";
import { visitor } from "./session-helpers";
import { complete, newChannel, sellAndShip } from "./sales-helpers";

const db = testDb();
const app = globalThis as unknown as { pool?: { end: () => Promise<void> } };
beforeAll(() => {
  process.env.DATABASE_URL = db.pool.options.connectionString;
});
afterAll(() => app.pool?.end());

test("hiç kayıt yokken mizan tutuyor görünür", async () => {
  expect(await getTrialBalanceCheck()).toMatchObject({ is_balanced: true, is_stock_matching: true, stock_value: "0" });
});

test("tutarı sıfır olan hakediş fişsiz açılır", async () => {
  // Kesintisi olmayan kendi sitesi: para hiç yatmadıysa yazılacak fiş de yoktur.
  const channel = await newChannel(db, { marketplace: false, commission: 0, shipping: 0 });
  const variant = await newVariant(db);
  await openStock(db, variant, 1);
  await complete(db, await sellAndShip(db, channel, [[variant, 1]]));
  const expected = await db.value<string>("select expected from payout_due where channel_id = $1", [channel]);
  const payout = await db.value<number>("select create_payout($1, 0, $2, 'accounting')", [channel, expected]);
  expect(await getPayout(payout)).toMatchObject({ id: payout, paid_amount: "0.00", journal_entry_id: null });
});

test("bekleyenler yalnızca malı getiren satın almada 'ürünü geldi' diye görünür", async () => {
  const variant = await newVariant(db);
  await db.rows("select add_waitlist_entry($1, customer_id_for('Mert A.', 'Ankara'), 1)", [variant]);
  const supplier = await db.value<number>("insert into suppliers (name) values ('Tedarikçi') returning id");
  const order = () =>
    db.value<number>("select create_purchase_order($1, $2, 'admin')", [
      supplier,
      JSON.stringify([{ variant_id: variant, quantity: 5, unit_cost: 100 }]),
    ]);
  const first = await order();
  const second = await order();
  const line = await db.value<number>("select id from purchase_order_lines where purchase_order_id = $1", [first]);
  await db.rows("select receive_goods($1, $2, 'warehouse')", [first, JSON.stringify([{ line_id: line, quantity: 2 }])]);

  expect(await listReadyForPurchaseOrder(first)).toHaveLength(1);
  expect(await listReadyForPurchaseOrder(second)).toHaveLength(0);
});

describe("bekleyenlerin sayısı", () => {
  /** Bir ürün, 3 adetlik açık satın alma ve üç bekleyen: 1, 2 ve 5 adet isteyen. */
  async function waitingVariant() {
    const variant = await newVariant(db);
    for (const quantity of [1, 2, 5]) {
      await db.rows("select add_waitlist_entry($1, customer_id_for('Mert A.', 'Ankara'), $2)", [variant, quantity]);
    }
    const order = await db.value<number>(
      `with s as (insert into suppliers (name) values ('Tedarikçi ' || gen_random_uuid()) returning id)
       select create_purchase_order(id, $1, 'admin') from s`, [JSON.stringify([{ variant_id: variant, quantity: 3, unit_cost: 100 }])]);
    const product = await db.value<number>("select product_id from product_variants where id = $1", [variant]);
    return { variant, order, product };
  }

  test("ürün kutusunda adet değil kişi sayılır", async () => {
    const { product } = await waitingVariant();
    expect((await getProduct(product, true))!.variants[0].waiting).toBe(3);
  });

  test("izni olmayan rol için bekleyen bilgisi hiç gelmez", async () => {
    const { product, order } = await waitingVariant();
    expect((await getProduct(product, false))!.variants[0]).not.toHaveProperty("waiting");
    expect((await listPurchaseOrderLines(order, false))[0]).not.toHaveProperty("waiting");
  });

  test("mal kabul, yalnızca bu malla sırası gelecek kişileri sayar", async () => {
    const { variant, order } = await waitingVariant();
    // 3 adet, 5 isteyene yetmez.
    expect((await listPurchaseOrderLines(order, true))[0]).toMatchObject({ waiting: 3, waiting_next: 2 });
    await db.rows("select record_opening($1, 1, 100, 'admin')", [variant]);
    // 1 adet isteyen artık zaten haber verileceklerde.
    expect((await listPurchaseOrderLines(order, true))[0]).toMatchObject({ waiting: 3, waiting_next: 1 });
  });

  test("bekleme süresi İstanbul takvimine göre sayılır", async () => {
    const variant = await newVariant(db);
    // Dün gece 23:59: 24 saat dolmamış olsa bile 1 gündür bekliyor.
    await db.rows(
      `select add_waitlist_entry($1, customer_id_for('Gece K.', 'İzmir'), 1,
         ((now() at time zone 'Europe/Istanbul')::date - time '00:01') at time zone 'Europe/Istanbul')`, [variant]);
    expect((await listWaitlist()).find((row) => row.variant_id === variant)!.waiting_days).toBe(1);
  });
});

test("satın almayı göremeyen rol için yoldaki adet ve satın alma numarası hiç gelmez", async () => {
  const variant = await newVariant(db);
  const order = await db.value<number>(
    `with s as (insert into suppliers (name) values ('Gizli tedarikçi') returning id)
     select create_purchase_order(id, $1, 'admin') from s`, [JSON.stringify([{ variant_id: variant, quantity: 3, unit_cost: 100 }])]);
  const line = await db.value<number>("select id from purchase_order_lines where purchase_order_id = $1", [order]);
  await db.rows("select receive_goods($1, $2, 'warehouse')", [order, JSON.stringify([{ line_id: line, quantity: 1 }])]);

  const stockRow = async (incoming: boolean) =>
    (await listStock({ cost: false, incoming })).find((row) => row.variant_id === variant)!;
  expect(await stockRow(true)).toMatchObject({ incoming: 2, is_low: true, should_order: false });
  expect(await stockRow(false)).not.toHaveProperty("incoming");
  expect(await stockRow(false)).not.toHaveProperty("should_order");
  expect((await listMovements(variant, true))[0].purchase_order_id).toBe(order);
  expect((await listMovements(variant, false))[0]).not.toHaveProperty("purchase_order_id");
});

test("beklenen adet, listeye sığmayan siparişleri de sayar", async () => {
  const variant = await newVariant(db);
  const before = Number(await db.value("select coalesce(sum(remaining), 0) from purchase_order_summary"));
  await db.rows(
    `with s as (insert into suppliers (name) values ('Kalabalık tedarikçi') returning id)
     select create_purchase_order(s.id, $1, 'admin') from s, generate_series(1, 103)`,
    [JSON.stringify([{ variant_id: variant, quantity: 2, unit_cost: 100 }])]);
  const orders = await listPurchaseOrders();
  expect(orders).toHaveLength(100);
  expect(orders[0].open_total).toBe(before + 206);
});

test("rapor, role göstermeyeceği tutarı vaat etmez", () => {
  const texts = (role: "admin" | "sales" | "warehouse") => reportsFor(visitor(role)).map((report) => `${report.title} ${report.question}`).join(" ");
  expect(texts("admin")).toMatch(/Stok değeri.*ne kadar ediyor/);
  for (const role of ["sales", "warehouse"] as const) expect(texts(role)).not.toMatch(/değer|kaça|ne kadar|kâr/i);
  // Depo yoldaki malı görür, bu yüzden neye sipariş gerektiğini de okuyabilir; Satış göremez.
  expect(texts("warehouse")).toMatch(/Kritik stok Neye sipariş vermek/);
  expect(texts("sales")).toMatch(/Kritik stok Hangi varyant azaldı/);
});

test("adresteki sıfır baytı veritabanına gitmez", () => {
  expect(param({ status: "new\0" }, "status")).toBe("new");
  expect(param({ q: ["\0a", "b"] }, "q")).toBe("a");
});

test("son sayfa kayıt sayısından bulunur, boş liste de bir sayfadır", () => {
  expect([0, 1, 25, 26, 250].map(lastPage)).toEqual([1, 1, 1, 2, 10]);
});
