import { describe, expect, test } from "vitest";
import { entryLines, newVariant, openStock, testDb } from "./helpers";
import { complete, giveBack, newChannel, sellAndShip } from "./sales-helpers";

const db = testDb();

const due = async (channelId: number) =>
  (await db.rows<{ expected: string; item_count: number }>(
    "select expected, item_count from payout_due where channel_id = $1", [channelId]))[0];

const pay = (channelId: number, paid: string, expected: string) =>
  db.value<number>("select create_payout($1, $2, $3, 'accounting')", [channelId, paid, expected]);

const kinds = async (orderId: number) => ({
  sale: await entryLines(db, "e.sales_order_id = $1 and e.kind = 'sale'", [orderId]),
  cost: await entryLines(db, "e.sales_order_id = $1 and e.kind = 'cost_of_sale'", [orderId]),
  fees: await entryLines(db, "e.sales_order_id = $1 and e.kind = 'channel_fees'", [orderId]),
  salesReturn: await entryLines(db, "e.sales_order_id = $1 and e.kind = 'sales_return'", [orderId]),
  returnStock: await entryLines(db, "e.sales_order_id = $1 and e.kind = 'return_stock'", [orderId]),
  returnCommission: await entryLines(db, "e.sales_order_id = $1 and e.kind = 'return_commission'", [orderId]),
  returnShipping: await entryLines(db, "e.sales_order_id = $1 and e.kind = 'return_shipping'", [orderId]),
});

describe("TASARIM.md bölüm 6'daki fişler", () => {
  test("satış, maliyet, kesinti, hakediş ve iade fişleri birebir oluşur", async () => {
    const channel = await newChannel(db);
    const krampon = await newVariant(db);
    await openStock(db, krampon, 6, 1100);
    const order = await sellAndShip(db, channel, [[krampon, 1]]);
    await complete(db, order);

    expect(await due(channel)).toEqual({ expected: "1688.00", item_count: 1 });
    const payout = await pay(channel, "1688", "1688");
    expect(await entryLines(db, "e.payout_id = $1", [payout])).toEqual([
      "102 1688.00", "193 20.00", "320 492.00", "120 -2200.00",
    ]);

    await giveBack(db, order, krampon, 1);
    expect(await kinds(order)).toEqual({
      sale: ["120 2200.00", "600 -2000.00", "391 -200.00"],
      cost: ["621 1100.00", "153 -1100.00"],
      fees: ["760 410.00", "191 82.00", "320 -492.00"],
      salesReturn: ["610 2000.00", "191 200.00", "120 -2200.00"],
      returnStock: ["153 1100.00", "621 -1100.00"],
      returnCommission: ["320 396.00", "760 -330.00", "191 -66.00"],
      returnShipping: ["760 80.00", "191 16.00", "320 -96.00"],
    });
  });

  test("ödenmiş siparişin iadesi sonraki hakedişten düşülür", async () => {
    const channel = await newChannel(db);
    const id = await newVariant(db);
    await openStock(db, id, 6);
    const order = await sellAndShip(db, channel, [[id, 1]]);
    await complete(db, order);
    await pay(channel, "1688", "1688");
    await giveBack(db, order, id, 1);
    // −2.200 satış + 396 komisyon − 96 dönüş kargosu + 20 stopaj
    expect((await due(channel)).expected).toBe("-1880.00");
    await pay(channel, "-1880", "-1880");
    const open = await db.rows(
      `select account_code, sum(debit - credit)::text as balance
         from journal_lines l join journal_entries e on e.id = l.journal_entry_id
         left join payouts p on p.id = e.payout_id
        where (e.sales_order_id = $1 or p.channel_id = $2) and account_code in ('120', '193', '320')
        group by account_code order by 1`,
      [order, channel],
    );
    expect(open).toEqual([
      { account_code: "120", balance: "0.00" },
      { account_code: "193", balance: "0.00" },
      { account_code: "320", balance: "0.00" },
    ]);
  });
});

describe("hakediş kontrolü", () => {
  test("eksik yatan para fark olarak görünür ve alacakta açık kalır", async () => {
    const channel = await newChannel(db);
    const id = await newVariant(db);
    await openStock(db, id, 5);
    await complete(db, await sellAndShip(db, channel, [[id, 1]]));
    const payout = await pay(channel, "1600", "1688");
    expect(await db.value("select difference from payouts where id = $1", [payout])).toBe("88.00");
    expect(await entryLines(db, "e.payout_id = $1", [payout])).toContain("120 -2112.00");
  });

  test("teslim edilmemiş sipariş hakedişe girmez, ödenen bir daha girmez", async () => {
    const channel = await newChannel(db);
    const id = await newVariant(db);
    await openStock(db, id, 5);
    const order = await sellAndShip(db, channel, [[id, 1]]);
    expect(await due(channel)).toBeUndefined();
    await complete(db, order);
    await pay(channel, "1688", "1688");
    expect(await due(channel)).toBeUndefined();
    await expect(pay(channel, "0", "0")).rejects.toThrow(/bekleyen/i);
  });

  test("ekrandaki beklenen tutar eskidiyse kayıt reddedilir", async () => {
    const channel = await newChannel(db);
    const id = await newVariant(db);
    await openStock(db, id, 5);
    await complete(db, await sellAndShip(db, channel, [[id, 1]]));
    await expect(pay(channel, "1688", "1000")).rejects.toThrow(/değişti/);
  });

  test("beklenenle ters işaretli ya da 10 katını aşan tutar reddedilir", async () => {
    const channel = await newChannel(db);
    const id = await newVariant(db);
    await openStock(db, id, 5);
    const order = await sellAndShip(db, channel, [[id, 1]]);
    await complete(db, order);
    await expect(pay(channel, "-1688", "1688")).rejects.toThrow(/eksi olamaz/);
    await expect(pay(channel, "168800", "1688")).rejects.toThrow(/10 katından fazla/);
    await pay(channel, "1688", "1688");
    await giveBack(db, order, id, 1);
    await expect(pay(channel, "1880", "-1880")).rejects.toThrow(/eksi girin/);
    await pay(channel, "0", "-1880");
  });

  test("toplamı bir milyarı geçen hakediş de kaydedilir", async () => {
    const channel = await newChannel(db);
    const id = await newVariant(db, { price: 999_999 });
    await openStock(db, id, 1300);
    for (let i = 0; i < 13; i++) await complete(db, await sellAndShip(db, channel, [[id, 100]]));
    const { expected } = await due(channel);
    expect(expected.length).toBeGreaterThan("1000000000".length);
    await pay(channel, expected, expected);
    expect(await due(channel)).toBeUndefined();
  });

  test("aynı anda iki kez kaydedilen hakedişten biri geçer", async () => {
    const channel = await newChannel(db);
    const id = await newVariant(db);
    await openStock(db, id, 5);
    await complete(db, await sellAndShip(db, channel, [[id, 1]]));
    const results = await Promise.allSettled([pay(channel, "1688", "1688"), pay(channel, "1688", "1688")]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });
});

describe("mizan", () => {
  test("borç toplamı alacak toplamına eşittir", async () => {
    const [totals] = await db.rows<Record<string, string>>(
      `select sum(debit)::text as d, sum(credit)::text as c, sum(debit_balance)::text as db, sum(credit_balance)::text as cb
         from trial_balance`);
    expect(totals.d).toBe(totals.c);
    expect(totals.db).toBe(totals.cb);
    expect(Number(totals.d)).toBeGreaterThan(0);
  });

  test("153 hesabının bakiyesi depodaki malın değeridir", async () => {
    expect(await db.value("select debit_balance from trial_balance where code = '153'")).toBe(
      await db.value("select sum(stock_value) from variant_stock"),
    );
  });
});

describe("İz: siparişin alacağı", () => {
  const trail = (order: number) =>
    db.rows("select kind, before, change, after from receivable_history where sales_order_id = $1 order by occurred_at, journal_entry_id", [order]);

  test("kargoda açılır, hakedişle kapanır; sonradan gelen iade eksiye düşürür", async () => {
    const channel = await newChannel(db);
    const id = await newVariant(db);
    await openStock(db, id, 6, 1100);
    const order = await sellAndShip(db, channel, [[id, 1]]);
    await complete(db, order);
    await pay(channel, "1688.00", "1688.00");
    await giveBack(db, order, id, 1);
    expect(await trail(order)).toEqual([
      { kind: "sale", before: "0.00", change: "2200.00", after: "2200.00" },
      { kind: "payout", before: "2200.00", change: "-2200.00", after: "0.00" },
      { kind: "sales_return", before: "0.00", change: "-2200.00", after: "-2200.00" },
    ]);
    await pay(channel, "-1900.00", (await due(channel)).expected);
    expect((await trail(order)).at(-1)).toMatchObject({ kind: "payout", change: "2200.00", after: "0.00" });
  });

  test("fişi olmayan hakediş de siparişin alacağını kapatır", async () => {
    // Kargosu satıcıda olan pazaryerinde değişim: iade ile yeni sipariş birbirini götürür, yatan 0'dır.
    const channel = await newChannel(db, { shipping: 0 });
    const id = await newVariant(db);
    await openStock(db, id, 6, 1100);
    const sell = async () => {
      const order = await sellAndShip(db, channel, [[id, 1]]);
      await complete(db, order);
      return order;
    };
    const first = await sell();
    const { expected } = await due(channel);
    await pay(channel, expected, expected);
    await giveBack(db, first, id, 1);
    const second = await sell();
    const payout = await pay(channel, "0", "0.00");
    expect(await entryLines(db, "e.payout_id = $1", [payout])).toEqual([]);
    expect(await trail(first)).toMatchObject([{ after: "2200.00" }, { after: "0.00" }, { after: "-2200.00" }, { kind: "payout", after: "0.00" }]);
    expect(await trail(second)).toMatchObject([{ kind: "sale", after: "2200.00" }, { kind: "payout", change: "-2200.00", after: "0.00" }]);
    // Kesintisiz kanalda hiç yatmayan para: eksik hakedişte durur, siparişte değil.
    const own = await newChannel(db, { marketplace: false, commission: 0, shipping: 0 });
    const unpaid = await sellAndShip(db, own, [[id, 1]]);
    await complete(db, unpaid);
    await pay(own, "0", "2200.00");
    expect((await trail(unpaid)).at(-1)).toMatchObject({ kind: "payout", after: "0.00" });
  });

  test("hesaptaki toplam, siparişlerin alacağı artı eksik yatan tutardır", async () => {
    const [row] = await db.rows<{ account: string; orders: string; short: string }>(
      `select (select sum(debit - credit) from journal_lines where account_code = '120') as account,
              (select sum(change) from receivable_history) as orders,
              (select sum(difference) from payouts) as short`);
    expect(await db.value("select $1::numeric = $2::numeric + $3::numeric", [row.account, row.orders, row.short])).toBe(true);
  });
});

describe("İz: siparişten bankaya kalan", () => {
  test("örnek siparişte 1.688, tamamı iade edilince iki kargo kadar eksi", async () => {
    const channel = await newChannel(db);
    const id = await newVariant(db);
    await openStock(db, id, 6, 1100);
    const order = await sellAndShip(db, channel, [[id, 1]]);
    const bank = () => db.value("select payable from sales_order_bank where sales_order_id = $1", [order]);
    expect(await bank()).toBe("1688.00");
    await giveBack(db, order, id, 1);
    expect(await bank()).toBe("-192.00");
  });

  test("parça parça iadede hakedişe giren tutarla aynıdır", async () => {
    const channel = await newChannel(db, { commission: 17.3, withholding: 1.1, shipping: 91.35 });
    const id = await newVariant(db, { price: 333.33 });
    await openStock(db, id, 9);
    const order = await sellAndShip(db, channel, [[id, 7]]);
    await giveBack(db, order, id, 2);
    await giveBack(db, order, id, 3);
    await complete(db, order);
    expect(await db.value("select payable from sales_order_bank where sales_order_id = $1", [order])).toBe((await due(channel)).expected);
  });
});
