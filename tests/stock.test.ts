import { describe, expect, test } from "vitest";
import { entryLines, newVariant, openStock, stock, testDb } from "./helpers";

const db = testDb();

/** Tedarikçiden sipariş verip tamamını teslim alır. */
async function receive(variantId: number, quantity: number, unitCost: number) {
  const supplier = await db.value("insert into suppliers (name) values ('Tedarikçi ' || gen_random_uuid()) returning id");
  const order = await db.value("select create_purchase_order($1, $2, 'admin')", [
    supplier, JSON.stringify([{ variant_id: variantId, quantity, unit_cost: unitCost }]),
  ]);
  const line = await db.value("select id from purchase_order_lines where purchase_order_id = $1", [order]);
  await db.rows("select receive_goods($1, $2, 'warehouse')", [order, JSON.stringify([{ line_id: line, quantity }])]);
}

describe("stok hareketleri", () => {
  test("eldeki adet hareketlerin toplamıdır", async () => {
    const id = await newVariant(db);
    await openStock(db, id, 8);
    await db.rows("select record_count($1, 7, 'raf sayımı', 'warehouse')", [id]);
    await db.rows("select record_damage($1, 2, 'ıslanmış', 'warehouse')", [id]);
    const total = await db.value(
      "select sum(quantity)::int from stock_movements where variant_id = $1",
      [id],
    );
    expect(total).toBe(5);
    expect((await stock(db, id)).on_hand).toBe(5);
  });

  test("hareketi olmayan varyantın stoğu 0 görünür", async () => {
    const id = await newVariant(db);
    expect(await stock(db, id)).toMatchObject({ on_hand: 0, reserved: 0, available: 0 });
  });

  test("eldekinden fazla çıkış reddedilir, hiçbir iz bırakmaz", async () => {
    const id = await newVariant(db);
    await openStock(db, id, 3);
    await expect(
      db.rows("select record_damage($1, 4, null, 'warehouse')", [id]),
    ).rejects.toThrow(/Stok yetersiz/);
    expect((await stock(db, id)).on_hand).toBe(3);
    expect(await entryLines(db, "e.kind = 'damage'")).not.toContain("689 4400.00");
  });

  test("doğrudan INSERT ile de stok eksiye düşürülemez", async () => {
    const id = await newVariant(db);
    await openStock(db, id, 1);
    await expect(
      db.rows(
        `insert into stock_movements (variant_id, type, quantity, total_cost, actor)
         values ($1, 'damage', -2, -2200, 'admin')`,
        [id],
      ),
    ).rejects.toThrow(/Stok yetersiz/);
  });

  test("hareket değiştirilemez, silinemez, tablo boşaltılamaz", async () => {
    const id = await newVariant(db);
    await openStock(db, id, 1);
    await expect(db.rows("update stock_movements set quantity = 9 where variant_id = $1", [id])).rejects.toThrow(/ters kayıt/);
    await expect(db.rows("delete from stock_movements where variant_id = $1", [id])).rejects.toThrow(/ters kayıt/);
    await expect(db.rows("truncate stock_movements cascade")).rejects.toThrow(/ters kayıt/);
  });

  test("aynı anda iki çıkıştan yalnızca biri son ürünü alır", async () => {
    const id = await newVariant(db);
    await openStock(db, id, 1);
    const results = await Promise.allSettled(
      [1, 2].map(() => db.rows("select record_damage($1, 1, null, 'warehouse')", [id])),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await stock(db, id)).on_hand).toBe(0);
  });
});

describe("sayım", () => {
  test("sayım eksiği farkı kadar çıkış ve 197/153 fişi yazar", async () => {
    const id = await newVariant(db);
    await openStock(db, id, 10);
    const movement = await db.value<number>("select record_count($1, 8, null, 'warehouse')", [id]);
    expect((await stock(db, id)).on_hand).toBe(8);
    expect(await entryLines(db, "e.stock_movement_id = $1", [movement])).toEqual(["197 2200.00", "153 -2200.00"]);
  });

  test("sayım fazlası ortalama maliyetle girer, 153/397 fişi yazar", async () => {
    const id = await newVariant(db);
    await openStock(db, id, 10);
    const movement = await db.value<number>("select record_count($1, 11, null, 'warehouse')", [id]);
    expect(await entryLines(db, "e.stock_movement_id = $1", [movement])).toEqual(["153 1100.00", "397 -1100.00"]);
    expect((await stock(db, id)).average_cost).toBe("1100.00");
  });

  test("fark yoksa hareket yazılmaz", async () => {
    const id = await newVariant(db);
    await openStock(db, id, 4);
    expect(await db.value("select record_count($1, 4, null, 'warehouse')", [id])).toBeNull();
  });

  test("maliyeti bilinmeyen ürüne sayımla stok girilemez", async () => {
    const id = await newVariant(db);
    await expect(db.rows("select record_count($1, 2, null, 'warehouse')", [id])).rejects.toThrow(/maliyet/i);
  });

  test("tükenmiş üründe sayım fazlası son bilinen maliyetle girer", async () => {
    const id = await newVariant(db);
    await openStock(db, id, 1);
    await db.rows("select record_damage($1, 1, null, 'warehouse')", [id]);
    await db.rows("select record_count($1, 1, null, 'warehouse')", [id]);
    expect((await stock(db, id)).stock_value).toBe("1100.00");
  });
});

describe("ters kayıt", () => {
  test("yanlış hasar kaydı ters hareketle düzelir, fişi de tersine döner", async () => {
    const id = await newVariant(db);
    await openStock(db, id, 5);
    const damage = await db.value<number>("select record_damage($1, 2, null, 'warehouse')", [id]);
    const reversal = await db.value<number>("select reverse_movement($1, 'warehouse')", [damage]);
    expect(await stock(db, id)).toMatchObject({ on_hand: 5, stock_value: "5500.00" });
    expect(await entryLines(db, "e.stock_movement_id = $1", [reversal])).toEqual(["153 2200.00", "689 -2200.00"]);
  });

  test("bir hareket iki kez geri alınamaz, ters kaydın tersi alınamaz", async () => {
    const id = await newVariant(db);
    await openStock(db, id, 5);
    const count = await db.value<number>("select record_count($1, 4, null, 'warehouse')", [id]);
    const reversal = await db.value<number>("select reverse_movement($1, 'warehouse')", [count]);
    await expect(db.rows("select reverse_movement($1, 'warehouse')", [count])).rejects.toThrow(/geri alın/);
    await expect(db.rows("select reverse_movement($1, 'warehouse')", [reversal])).rejects.toThrow(/geri alın/);
  });

  test("yanlış sayım fazlası, araya zamlı mal girse de ilk tutarıyla geri çıkar", async () => {
    const id = await newVariant(db);
    await openStock(db, id, 10, 100);
    const count = await db.value<number>("select record_count($1, 20, null, 'warehouse')", [id]);
    await receive(id, 10, 400);
    const reversal = await db.value<number>("select reverse_movement($1, 'warehouse')", [count]);
    expect(await entryLines(db, "e.stock_movement_id in ($1, $2)", [count, reversal])).toEqual([
      "153 1000.00", "397 -1000.00", "397 1000.00", "153 -1000.00",
    ]);
    expect(await stock(db, id)).toMatchObject({ on_hand: 20, stock_value: "5000.00" });
  });

  test("ters kayıt rafı boşaltıyorsa kalan değerin tamamı çıkar", async () => {
    const id = await newVariant(db);
    await openStock(db, id, 1, 100);
    const count = await db.value<number>("select record_count($1, 2, null, 'warehouse')", [id]);
    await receive(id, 1, 400);
    await db.rows("select record_damage($1, 2, null, 'warehouse')", [id]);
    await db.rows("select reverse_movement($1, 'warehouse')", [count]);
    expect(await stock(db, id)).toMatchObject({ on_hand: 0, stock_value: "0.00" });
  });

  test("mal kabul buradan geri alınamaz", async () => {
    const id = await newVariant(db);
    await receive(id, 5, 100);
    const receipt = await db.value<number>("select id from stock_movements where variant_id = $1", [id]);
    await expect(db.rows("select reverse_movement($1, 'admin')", [receipt])).rejects.toThrow(/geri alınamaz/);
  });
});

describe("açılış stoku", () => {
  test("yalnızca ilk hareket olabilir ve 153/500 fişi yazar", async () => {
    const id = await newVariant(db);
    await openStock(db, id, 2);
    const movement = await db.value<number>("select id from stock_movements where variant_id = $1", [id]);
    expect(await entryLines(db, "e.stock_movement_id = $1", [movement])).toEqual(["153 2200.00", "500 -2200.00"]);
    await expect(openStock(db, id, 2)).rejects.toThrow(/açılış/i);
  });

  test("yanlış maliyetle yazılan açılış geri alınır ve doğrusu yeniden yazılır", async () => {
    const id = await newVariant(db);
    await openStock(db, id, 10, 11000);
    const wrong = await db.value<number>("select id from stock_movements where variant_id = $1", [id]);
    const reversal = await db.value<number>("select reverse_movement($1, 'admin')", [wrong]);
    expect(await stock(db, id)).toMatchObject({ on_hand: 0, stock_value: "0.00" });
    expect(await entryLines(db, "e.stock_movement_id = $1", [reversal])).toEqual(["500 110000.00", "153 -110000.00"]);
    // Geri alınan açılışın maliyeti bir daha kullanılmaz: sayım yanlış maliyeti geri getiremez.
    await expect(db.rows("select record_count($1, 10, null, 'admin')", [id])).rejects.toThrow(/maliyeti bilinmiyor/);
    await openStock(db, id, 10, 1100);
    expect(await stock(db, id)).toMatchObject({ on_hand: 10, stock_value: "11000.00", average_cost: "1100.00" });
    await expect(openStock(db, id, 1)).rejects.toThrow(/açılış/i);
    await expect(db.rows("select reverse_movement($1, 'admin')", [wrong])).rejects.toThrow(/zaten geri alınmış/);
  });

  test("açılıştan sonra hareket varsa önce onlar geri alınır", async () => {
    const id = await newVariant(db);
    await openStock(db, id, 10, 11000);
    const opening = await db.value<number>("select id from stock_movements where variant_id = $1", [id]);
    const count = await db.value<number>("select record_count($1, 8, null, 'admin')", [id]);
    await expect(db.rows("select reverse_movement($1, 'admin')", [opening])).rejects.toThrow(/başka hareket var/);
    await db.rows("select reverse_movement($1, 'admin')", [count]);
    await db.rows("select reverse_movement($1, 'admin')", [opening]);
    expect(await stock(db, id)).toMatchObject({ on_hand: 0, stock_value: "0.00" });
    await openStock(db, id, 10, 1100);
    expect((await stock(db, id)).average_cost).toBe("1100.00");
  });

  test("birim maliyet bir milyon TL'den az olmalı", async () => {
    const id = await newVariant(db);
    await expect(openStock(db, id, 1, 1_000_000)).rejects.toThrow(/birim maliyet/i);
  });
});

describe("muhasebe temeli", () => {
  test("borcu alacağına eşit olmayan fiş kaydedilemez", async () => {
    const client = await db.pool.connect();
    try {
      await client.query("begin");
      const { rows } = await client.query(
        `insert into journal_entries (kind, description, actor) values ('count', 'bozuk', 'admin') returning id`,
      );
      await client.query(
        `insert into journal_lines (journal_entry_id, account_code, debit, credit)
         values ($1, '153', 100, 0), ($1, '397', 0, 99.99)`,
        [rows[0].id],
      );
      await expect(client.query("commit")).rejects.toThrow(/eşit değil/);
    } finally {
      await client.query("rollback").catch(() => {});
      client.release();
    }
  });

  test("satırsız fiş kaydedilemez", async () => {
    await expect(
      db.rows(`insert into journal_entries (kind, description, actor) values ('count', 'boş', 'admin')`),
    ).rejects.toThrow(/satırı yok/);
  });

  test("fiş değiştirilemez ve silinemez", async () => {
    await expect(db.rows("update journal_lines set debit = debit + 1 where debit > 0")).rejects.toThrow(/ters kayıt/);
    await expect(db.rows("delete from journal_entries")).rejects.toThrow(/ters kayıt/);
  });

  test("kayıtlı fişe sonradan satır eklenemez, dengeli olsa bile", async () => {
    const id = await newVariant(db);
    await openStock(db, id, 1);
    await expect(
      db.rows(`insert into journal_lines (journal_entry_id, account_code, debit, credit)
               select max(id), '102', 50, 0 from journal_entries union all select max(id), '500', 0, 50 from journal_entries`),
    ).rejects.toThrow(/Kayıtlı fişe satır eklenemez/);
  });

  test("153 hesabı depodaki malın değerine eşittir", async () => {
    const ledger = await db.value("select sum(debit - credit)::text from journal_lines where account_code = '153'");
    const shelves = await db.value("select sum(stock_value)::text from variant_stock");
    expect(ledger).toBe(shelves);
  });
});
