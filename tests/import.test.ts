import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import type { Pool } from "pg";
import { importCounts, importProducts } from "@/lib/actions/import";
import { sameKey, visible } from "@/lib/actions/input";
import { roles } from "@/lib/permissions";
import { listCountableVariants } from "@/lib/queries/import";
import { countList } from "@/lib/import/samples";
import type { ImportResult } from "@/lib/import/preview";
import { resetDemo } from "../scripts/migrate.mjs";
import { newVariant, openStock, stock, testDb } from "./helpers";
import { approve, newChannel, newSale, ship } from "./sales-helpers";
import { newUser, signInAs } from "./session-helpers";

// Gerçek kurulumda her rolden bir kişi giriş yapmıştır; demoda aynı değişken seçilen roldür.
let role = "admin";
const sessions: Record<string, string> = {};
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => ({ value: name === "role" ? role : sessions[role] }) }) }));
vi.mock("next/cache", () => ({ refresh: () => {} }));

const db = testDb();
const app = globalThis as unknown as { pool?: Pool };

async function useDatabase(connectionString: string | undefined) {
  await app.pool?.end();
  app.pool = undefined;
  process.env.DATABASE_URL = connectionString;
}
beforeAll(async () => {
  for (const one of roles) sessions[one] = await signInAs(db, await newUser(db, [one]));
  await useDatabase(db.pool.options.connectionString);
});
beforeEach(() => void (role = "admin"));
afterAll(async () => {
  await app.pool?.end();
});

type Action = typeof importProducts;
const send = (action: Action, text: string | null, seen?: string) => {
  const form = new FormData();
  if (text !== null) form.set("file", new File([text], "deneme.csv"));
  if (seen !== undefined) form.set("seen", seen);
  return action(null, form);
};
/** Ekrandaki akış: önce önizleme, sonra aynı dosyayla onay. */
async function load(action: Action, text: string): Promise<ImportResult> {
  const first = await send(action, text);
  if (!first.preview) return first;
  return send(action, text, first.preview.seen);
}
const statuses = (result: ImportResult) => result.preview?.rows.map((row) => row.status);
const notes = (result: ImportResult) => result.preview?.rows.map((row) => row.note);

const header = "Ürün adı;Kategori;Satış fiyatı;KDV;Renk;Beden;Barkod;Stok kodu;Kritik sınır;Açılış adedi;Birim maliyet";
const products = (...rows: string[]) => [header, ...rows].join("\n");
const variantCount = () => db.value<number>("select count(*)::int from product_variants");

describe("aynı kayıt kuralı", () => {
  test("program ve veritabanı aynı yazılışları aynı sayar", async () => {
    const samples = [
      "KIRMIZI", "kırmızı", "Kirmizi", "İĞNE", "ığne", "ÇİM SAHA ŞORTU", "Âlâ", "AT-KIR-1", "at-kır-1", "42.5", "42,5", "1.2.3", "A.1", "8-9",
      "Uyku tulumu,-5", "Uyku tulumu, -5", "a;  b", "Üst / Alt", "ÖRGÜ", "ẞ", "", "10 YAŞ",
    ];
    // Harfi iki parça yazan programlar: S + kuyruk, I + nokta. Ekranda aynı görünür, aynı sayılır.
    samples.push(...["YEŞİL ŞORT", "gümüş İp"].map((value) => visible(value.normalize("NFD"))), visible("SİYAH".toLowerCase()));
    const rows = await db.rows<{ key: string }>("select same_key(t) as key from unnest($1::text[]) with ordinality u(t, n) order by n", [samples]);
    expect(rows.map((row) => row.key)).toEqual(samples.map(sameKey));
    expect(samples.slice(-3).map(sameKey)).toEqual(["YEŞİL ŞORT", "gümüş İp", "SİYAH"].map(sameKey));
  });

  test("birbirinden yalnızca yazılışla ayrılan ikinci ürün, varyant ya da kod açılamaz", async () => {
    const product = (name: string) => db.value<number>("insert into products (name, category, price, vat_rate) values ($1, 'Giyim', 100, 10) returning id", [name]);
    const id = await product("Kırmızı bone");
    await expect(product("KIRMIZI BONE")).rejects.toMatchObject({ code: "23505" });
    const variant = (color: string, size: string, sku: string | null = null) =>
      db.rows("insert into product_variants (product_id, color, size, sku) values ($1, $2, $3, $4)", [id, color, size, sku]);
    await variant("Kırmızı", "42,5", "AT-KIR-1");
    await expect(variant("KIRMIZI", "42,5")).rejects.toMatchObject({ code: "23505" });
    await expect(variant("Kırmızı", "42.5")).rejects.toMatchObject({ code: "23505" });
    await expect(variant("Mavi", "42", "at-kır-1")).rejects.toMatchObject({ code: "23505" });
    await variant("Mavi", "42", "AT-KIR-2");
    await db.rows("delete from product_variants where product_id = $1", [id]);
    await db.rows("delete from products where id = $1", [id]);
  });
});

describe("ürün dosyası", () => {
  test("önizleme hiçbir şey yazmaz, onay ürünü, varyantı ve açılışı birlikte yazar", async () => {
    const file = products(
      "Çim saha kramponu;Ayakkabı;2.200,00;10;Siyah;42;8690000000011;KRM-42;2;6;1.100,00",
      "Çim saha kramponu;Ayakkabı;2.200,00;10;Siyah;43;8690000000028;KRM-43;;;",
      "Futbol topu;Ekipman;750;%20;Beyaz;5 numara;;;;4;₺320,50",
    );
    const first = await send(importProducts, file);
    expect(first).toMatchObject({ ok: true });
    expect(statuses(first)).toEqual(["new", "new", "new"]);
    expect(await variantCount()).toBe(0);

    const done = await send(importProducts, file, first.preview!.seen);
    expect(done).toMatchObject({ ok: true, href: "/products" });
    expect(done.preview).toBeUndefined();
    expect(await db.rows(
      `select p.name, p.price, p.vat_rate, v.size, v.barcode, v.sku, v.reorder_level, s.on_hand, s.average_cost
         from product_variants v join products p on p.id = v.product_id join variant_stock s on s.variant_id = v.id order by v.id`,
    )).toEqual([
      { name: "Çim saha kramponu", price: "2200.00", vat_rate: "10.00", size: "42", barcode: "8690000000011", sku: "KRM-42", reorder_level: 2, on_hand: 6, average_cost: "1100.00" },
      { name: "Çim saha kramponu", price: "2200.00", vat_rate: "10.00", size: "43", barcode: "8690000000028", sku: "KRM-43", reorder_level: 3, on_hand: 0, average_cost: null },
      { name: "Futbol topu", price: "750.00", vat_rate: "20.00", size: "5 numara", barcode: null, sku: null, reorder_level: 3, on_hand: 4, average_cost: "320.50" },
    ]);
    expect(await db.value("select sum(debit)::text from journal_lines where account_code = '153'")).toBe("7882.00");
  });

  test("aynı dosya ikinci kez yüklenince hiçbir şey değişmez", async () => {
    const file = products(
      "Çim saha kramponu;Ayakkabı;2.200,00;10;Siyah;42;8690000000011;KRM-42;2;6;1.100,00",
      "ÇİM SAHA KRAMPONU;Ayakkabı;2.200,00;10;siyah;43;8690000000028;KRM-43;;;",
    );
    const before = await db.value("select count(*)::int from stock_movements");
    const first = await send(importProducts, file);
    expect(statuses(first)).toEqual(["same", "same"]);
    expect(await send(importProducts, file, first.preview!.seen)).toEqual({ ok: false, message: "Dosyada kaydedilecek yeni bilgi yok." });
    expect(await variantCount()).toBe(3);
    expect(await db.value("select count(*)::int from stock_movements")).toBe(before);
  });

  test("kayıtlı varyantın yalnızca boş barkodu ve yazılmamış açılışı dolar", async () => {
    const result = await load(importProducts, products(
      "Futbol topu;Ekipman;999;20;Beyaz;5 numara;8690000000035;TOP-5;;9;500",
      "Çim saha kramponu;Ayakkabı;2200;10;Siyah;43;;;;3;1.050",
    ));
    expect(result).toMatchObject({ ok: true });
    expect(await db.rows(
      `select v.barcode, v.sku, p.price, s.on_hand from product_variants v join products p on p.id = v.product_id
         join variant_stock s on s.variant_id = v.id where v.size in ('43', '5 numara') order by v.id`,
    )).toEqual([
      { barcode: "8690000000028", sku: "KRM-43", price: "2200.00", on_hand: 3 },
      // Hareketi olan üründe açılış yazılmaz, fiyat dosyadan değişmez.
      { barcode: "8690000000035", sku: "TOP-5", price: "750.00", on_hand: 4 },
    ]);
  });

  test("kayıttan farklı olan hiçbir bilgi sessizce geçilmez, önizlemede söylenir", async () => {
    const result = await send(importProducts, products(
      "Futbol topu;Ekipman;999;20;Beyaz;5 numara;;;;;",
      "Çim saha kramponu;Ayakkabı;2200;10;Siyah;42;8690000099999;BASKA;9;50;1.000",
    ));
    expect(statuses(result)).toEqual(["same", "same"]);
    expect(notes(result)).toEqual([
      "Zaten kayıtlı. Dosyada farklı olan fiyat değişmez.",
      "Zaten kayıtlı. Açılış yeniden yazılmaz. Dosyada farklı olan barkod, stok kodu, kritik sınır değişmez.",
    ]);
    // Barkod sütununda dosyadaki değil kayıtlı olan görünür.
    expect(result.preview!.rows[1].cells[1]).toBe("8690000000011\nKRM-42");
  });

  test("kaydedilecek stok kodu da önizlemede görünür", async () => {
    const result = await send(importProducts, products("Pelerin;Giyim;100;10;Mavi;M;8690000000509;PLR-M;;;", "Pelerin;Giyim;100;10;Mavi;L;;PLR-L;;;"));
    expect(result.preview!.rows.map((row) => row.cells[1])).toEqual(["8690000000509\nPLR-M", "PLR-L"]);
  });

  test("noktayla yazılan yarım numara, virgülle kayıtlı olana gider", async () => {
    await load(importProducts, products("Bot;Ayakkabı;900;10;Siyah;42,5;;;;;"));
    const file = products("Bot;Ayakkabı;900;10;Siyah;42.5;;;;5;50");
    expect((await send(importProducts, file)).preview!.rows[0].cells[0]).toBe("Bot, Siyah, 42,5");
    expect(await load(importProducts, file)).toMatchObject({ ok: true });
    expect(await db.rows("select v.size, s.on_hand from product_variants v join products p on p.id = v.product_id join variant_stock s on s.variant_id = v.id where p.name = 'Bot'"))
      .toEqual([{ size: "42,5", on_hand: 5 }]);
  });

  test("iki parça yazılmış Türkçe harf ikinci bir varyant açmaz", async () => {
    await load(importProducts, products("Yağmurluk;Giyim;900;10;SİYAH;M;;;;5;50", "Yağmurluk;Giyim;900;10;Yeşil;M;;;;5;50"));
    const again = products(`${"Yağmurluk".normalize("NFD")};Giyim;900;10;${"SİYAH".toLowerCase()};M;;;;5;50`, `Yağmurluk;Giyim;900;10;${"YEŞİL".normalize("NFD")};M;;;;5;50`);
    expect(statuses(await send(importProducts, again))).toEqual(["same", "same"]);
  });

  test("Excel'in sayı diye biçimlediği adet okunur", async () => {
    const file = products("Bileklik;Ekipman;60;20;Siyah;S;;;4,00;5,00;20", "Bileklik;Ekipman;60;20;Siyah;M;;;;1.200;20", "Bileklik;Ekipman;60;20;Siyah;L;;;;1.200,00;20", "Bileklik;Ekipman;60;20;Siyah;XL;;;;6.0;20");
    const first = await send(importProducts, file);
    expect(notes(first)!.every((note) => /adet açılış/.test(note)), String(notes(first))).toBe(true);
    // Önizleme dosyadaki yazılışı değil, kaydedilecek adedi gösterir.
    expect(first.preview!.rows.map((row) => row.cells[4])).toEqual(["5", "1200", "1200", "6"]);
    for (const quantity of ["2,5", "1,200", "1.20", "5,001", "0.500", "0.005", "012.500"]) {
      expect(notes(await send(importProducts, products(`Bileklik;Ekipman;60;20;Siyah;S;;;;${quantity};20`)))![0], quantity).toMatch(/Açılış adedi/);
    }
    // Bazı programlar 5 adedi "5.000" yazar, Excel ise 5000'i. Tahmin edilmez.
    for (const quantity of ["5.000", "12.000"]) {
      const [note] = notes(await send(importProducts, products(`Bileklik;Ekipman;60;20;Siyah;S;;;;${quantity};20`)))!;
      expect(note, quantity).toMatch(new RegExp(`${quantity.split(".")[0]} mi, ${quantity.replace(".", "")} mi belli değil`));
    }
  });

  test("aynı bilgiyi anlatan iki sütundan tam adı tutan okunur, öteki söylenir", async () => {
    const both = await send(importProducts, "Ürün;Ürün adı;Kategori;Fiyat;Satış fiyatı;KDV;Renk;Beden\nK-100;Şort Y;Giyim;500;350;10;Siyah;M");
    expect(both.preview!.rows[0].cells.slice(0, 3)).toEqual(["Şort Y, Siyah, M", "", "350,00"]);
    expect(both.preview!.ignored).toEqual(["Ürün", "Fiyat"]);
    // Aynı başlık iki kez varsa hangisinin doğru olduğu bilinemez.
    expect(await send(importProducts, "Ürün adı;Kategori;Fiyat;Fiyat;KDV;Renk;Beden\nŞort Y;Giyim;500;350;10;Siyah;M"))
      .toMatchObject({ ok: false, message: expect.stringMatching(/“Fiyat” ve “Fiyat”.*birini silin/) });
    // KDV dahil olduğunu söyleyen sütun, söylemeyenden önce gelir.
    const stated = await send(importProducts, "Ürün adı;Kategori;Satış fiyatı;Fiyat (KDV dahil);KDV;Renk;Beden\nŞort Y;Giyim;500;550;10;Siyah;M");
    expect(stated.preview!.rows[0].cells[2]).toBe("550,00");
  });

  test("KDV tutarı KDV oranı diye okunmaz", async () => {
    const file = (titles: string, values: string) => `Ürün adı;Kategori;Satış fiyatı;Renk;Beden;${titles}\nŞort Y;Giyim;550;Siyah;M;${values}`;
    for (const titles of ["KDV Oranı;KDV (TL)", "KDV Oranı;KDV", "KDV (%);KDV (TL)", "KDV;KDV TL", "KDV;KDV ₺"]) {
      const result = await send(importProducts, file(titles, "10;50"));
      expect(result.preview?.rows[0].cells[3], titles).toBe("%10");
      expect(result.preview!.ignored, titles).toEqual([titles.split(";")[1]]);
    }
    expect(await send(importProducts, file("KDV (TL)", "50"))).toMatchObject({ ok: false, message: expect.stringMatching(/sütunlar yok: KDV oranı/) });
  });

  test("önizleme KDV'yi ve birim maliyeti de gösterir, fiyatı aşan maliyet uyarılır", async () => {
    const result = await send(importProducts, products(
      "Matara;Ekipman;500;20;Mavi;Tek;;;;5;180,5",
      "Tulum;Giyim;500;10;Mavi;M;;;;5;215.457",
    ));
    expect(result.preview!.columns.map((column) => column.title)).toEqual(["Ürün", "Kodlar", "Fiyat (TL)", "KDV", "Adet", "Maliyet (TL)"]);
    expect(result.preview!.rows.map((row) => row.cells)).toEqual([
      ["Matara, Mavi, Tek", "", "500,00", "%20", "5", "180,50"],
      ["Tulum, Mavi, M", "", "500,00", "%10", "5", "215.457,00"],
    ]);
    expect(result.preview!.rows.map((row) => Boolean(row.isWarning))).toEqual([false, true]);
    expect(notes(result)![1]).toMatch(/maliyet satış fiyatından yüksek/i);
  });

  test("geri alınan açılış dosyayla yeniden yazılabilir", async () => {
    await load(importProducts, products("Dizlik;Ekipman;400;20;Siyah;M;8690000000400;;;10;11.000"));
    const id = await db.value<number>("select id from product_variants where barcode = '8690000000400'");
    await db.rows("select reverse_movement((select id from stock_movements where variant_id = $1), 'admin')", [id]);
    // Geri alınan açılışın yerine sayım girilemez, maliyeti belli değildir.
    expect(notes(await send(importCounts, "Barkod;Sayılan adet\n8690000000400;10"))![0]).toMatch(/açılış stoku/i);
    const file = products("Dizlik;Ekipman;400;20;Siyah;M;8690000000400;;;10;110");
    expect(statuses(await send(importProducts, file))).toEqual(["change"]);
    expect(await load(importProducts, file)).toMatchObject({ ok: true });
    expect(await stock(db, id)).toMatchObject({ on_hand: 10, average_cost: "110.00" });
  });

  test("aynı renk farklı harflerle yazılsa da tek renk olur", async () => {
    expect(await load(importProducts, products(
      "Kolluk;Ekipman;90;20;Siyah;M;;;;;",
      "KOLLUK;Ekipman;90;20;siyah;L;;;;;",
      "Kolluk;Ekipman;90;20;SİYAH;XL;;;;;",
      "Kolluk;Ekipman;90;20;SIYAH;xxl;;;;;",
    ))).toMatchObject({ ok: true });
    // Sonradan eklenen beden de kayıtlı renge gider; önizleme kaydedilecek yazılışı gösterir.
    const later = products("Kolluk;Ekipman;90;20;siyah;XS;;;;;", "Kolluk;Ekipman;90;20;Beyaz;XXL;;;;;");
    expect((await send(importProducts, later)).preview!.rows.map((row) => row.cells[0])).toEqual(["Kolluk, Siyah, XS", "Kolluk, Beyaz, xxl"]);
    await load(importProducts, later);
    expect(await db.rows("select color, array_agg(size order by v.id) as sizes from product_variants v join products p on p.id = v.product_id where p.name = 'Kolluk' group by color order by min(v.id)"))
      .toEqual([{ color: "Siyah", sizes: ["M", "L", "XL", "xxl", "XS"] }, { color: "Beyaz", sizes: ["xxl"] }]);
  });

  test("KDV'si ya da para birimi ters anlamlı sütun sessizce okunmaz", async () => {
    const swap = (from: string, to: string) => [header.replace(from, to), "Şort;Giyim;100;10;Siyah;M;;;;5;40"].join("\n");
    for (const title of ["Satış fiyatı (KDV hariç)", "Satış fiyatı (USD)"]) {
      expect(await send(importProducts, swap("Satış fiyatı", title))).toMatchObject({ ok: false, message: expect.stringMatching(/sütunlar yok: Satış fiyatı \(KDV dahil\)/) });
    }
    for (const title of ["Birim maliyet (KDV dahil)", "Birim maliyet (KDV'li)"]) {
      expect(await send(importProducts, swap("Birim maliyet", title))).toMatchObject({ ok: false, message: expect.stringContaining(`“${title}” sütunu “Birim maliyet (KDV hariç)” olarak okunsun mu`) });
    }
    // İki fiyat ve iki maliyet yan yana: ekinden hangisinin doğru olduğu bellidir.
    const pairs = await send(importProducts, "Ürün adı;Kategori;Fiyat;Satış fiyatı (KDV'li);KDV;Renk;Beden;Adet;Maliyet;Birim maliyet (KDV'siz)\nŞort;Giyim;500;550;10;Siyah;M;5;220;200");
    expect(pairs.preview!.rows[0].cells.slice(2)).toEqual(["550,00", "%10", "5", "200,00"]);
    expect(statuses(await send(importProducts, swap("Satış fiyatı", "SATIŞ FIYATI (TL)")))).toEqual(["new"]);
  });

  test("boş kalabilen sütunun eki tanınmazsa sütun sessizce atlanmaz", async () => {
    const file = (titles: string, values: string) => `Ürün adı;Kategori;Satış fiyatı;KDV;Renk;Beden;${titles}\nTozluk;Giyim;100;10;Siyah;M;${values}`;
    expect(await load(importProducts, file("Barkod (EAN);Stok kodu (SKU);Kritik sınır (adet)", "8690000000905;TZL-M;12"))).toMatchObject({ ok: true });
    expect(await db.rows("select barcode, sku, reorder_level from product_variants v join products p on p.id = v.product_id where p.name = 'Tozluk'"))
      .toEqual([{ barcode: "8690000000905", sku: "TZL-M", reorder_level: 12 }]);
    expect(await send(importProducts, file("Kritik sınır (depo)", "12"))).toMatchObject({ ok: false, message: expect.stringMatching(/“Kritik sınır \(depo\)”.*“Kritik sınır” yapın.*silin/) });
  });

  test("sonu sıfırla biten beden kayıtlıysa dosyada da kabul edilir", async () => {
    await load(importProducts, products("Direnç bandı;Ekipman;100;20;Mavi;2 m;;;;;"));
    await db.rows("update product_variants v set size = '2,50' from products p where p.id = v.product_id and p.name = 'Direnç bandı'");
    expect(statuses(await send(importProducts, products("Direnç bandı;Ekipman;100;20;Mavi;2.50;;;;5;40")))).toEqual(["change"]);
    // Yeni renk de kayıtlı yazılışla eklenir; yoksa aynı ürünün bir rengi 2,50, öbürü 2,5 olurdu.
    const color = await send(importProducts, products("Direnç bandı;Ekipman;100;20;Yeşil;2.50;;;;5;40"));
    expect(color.preview!.rows[0]).toMatchObject({ status: "new", cells: expect.arrayContaining([expect.stringContaining("2,50")]) });
    // Kayıtlı değilse ne yazılacağı söylenir. Dosyada iki kez geçmesi onu kayıtlı yapmaz.
    expect(statuses(await send(importProducts, products("Direnç bandı;Ekipman;100;20;Mavi;3,50;;;;5;40", "Direnç bandı;Ekipman;100;20;Yeşil;3,50;;;;5;40")))).toEqual(["error", "error"]);
    expect(notes(await send(importProducts, products("Direnç bandı;Ekipman;100;20;Mavi;3,50;;;;5;40")))![0]).toMatch(/\(3,50\).*3,5 yazın/);
  });

  test("her hatalı satır nedeniyle işaretlenir", async () => {
    const bad: [string, RegExp][] = [
      [";Giyim;100;10;Siyah;M;;;;;", /Ürün adı boş/],
      ["Şort;;100;10;Siyah;M;;;;;", /Kategori boş/],
      ["Şort;Giyim;bedava;10;Siyah;M;;;;;", /Satış fiyatı geçerli bir tutar/],
      ["Şort;Giyim;0;10;Siyah;M;;;;;", /Satış fiyatı 0,01/],
      ["Şort;Giyim;100;110;Siyah;M;;;;;", /KDV oranı 0 ile 100/],
      ["Şort;Giyim;100;10;;M;;;;;", /Renk boş/],
      ["Şort;Giyim;100;10;Siyah;M;8,69E+12;;;;", /Barkod.*Metin/],
      ["Şort;Giyim;100;10;Siyah;M;12;;;;", /Barkod 3 ile 40/],
      ...["8690000000028,00", "8690000000028.0", "8.690.000.000.035", "8.690.000.000.035,00", "########", "#YOK"].map(
        (code): [string, RegExp] => [`Şort;Giyim;100;10;Siyah;M;${code};;;;`, /Barkod bozulmuş.*Metin/]),
      ...["0,10", "0,1", "0.2", "%0,01"].map((rate): [string, RegExp] => [`Şort;Giyim;100;${rate};Siyah;M;;;;;`, /KDV oranı 0,.*10 yazın/]),
      ...["09.Ağu", "12.Eki", "8-Sep", "Eki.42", "8.09.2026", "8.09.26", "2026-09-08"].map(
        (size): [string, RegExp] => [`Şort;Giyim;100;10;Siyah;${size};;;;;`, /tarihe çevirmiş.*Metin/]),
      ...["42,00", "42.0", "42,50"].map((size): [string, RegExp] => [`Şort;Giyim;100;10;Siyah;${size};;;;;`, /Beden.*sayı.*Metin/]),
      ["#YOK;Giyim;100;10;Siyah;M;;;;;", /Ürün adı.*Excel hatası \(#YOK\)/],
      ["Şort;#AD?;100;10;Siyah;M;;;;;", /Kategori.*Excel hatası/],
      ["Şort;Giyim;100;10;#YOK;M;;;;;", /Renk.*Excel hatası/],
      ["Şort;Giyim;100;10;Siyah;####;;;;;", /Beden.*Excel hatası/],
      ["Şort;Giyim;100;10;Siyah;M;;;;5;", /irim maliyet/],
      ["Şort;Giyim;100;10;Siyah;M;;;;-5;50", /Açılış adedi/],
      ["Şort;Giyim;100;10;Siyah;M;;;;2,5;50", /Açılış adedi/],
      ["Şort;Giyim;100;10;Siyah;M;8690000000011;;;;", /Barkod.*başka.*kayıtlı/],
      ["Şort;Giyim;100;10;Siyah;M;;krm-42;;;", /Stok kodu.*başka.*kayıtlı/],
      ...["8,69E+12", "8.69E+12", "#YOK", "#AD?", "#BAŞV!", "####", "8.690.000.000.035"].map(
        (code): [string, RegExp] => [`Şort;Giyim;100;10;Siyah;M;;${code};;;`, /Stok kodu bozulmuş.*Metin/]),
      [`${"A".repeat(81)};Giyim;100;10;Siyah;M;;;;;`, /en fazla 80/],
    ];
    for (const [row, reason] of bad) {
      const result = await send(importProducts, products(row));
      expect(statuses(result), row).toEqual(["error"]);
      expect(notes(result)![0], row).toMatch(reason);
    }
  });

  test("sıra dışı ama doğru değerler reddedilmez", async () => {
    const result = await send(importProducts, products(
      "Çorap;Giyim;100;1;Siyah;8-9;123.456;;;;", "Çorap;Giyim;100;1;Siyah;36-38;A.12,00;;;;",
      "Kitap;Ekipman;100;0;Siyah;5 numara;;;;;", "Terlik;Ayakkabı;100;10,00;Siyah;42,5;;;;;",
      // Mağazanın kendi kodları: model, renk ve beden.
      ...["2301E42", "10E5", "101.002.042", "10.200.300", "1001.0", "#A12"].map((code, n) => `Çorap;Giyim;100;1;Mavi;${n};${code};${code};;;`),
      ...["305.000", "153.001.001.042"].map((code, n) => `Çorap;Giyim;100;1;Yeşil;${n};;${code};;;`),
    ));
    expect(notes(result)).toEqual(result.preview!.rows.map(() => ""));
    expect(new Set(statuses(result))).toEqual(new Set(["new"]));
  });

  test("Excel'in nokta koymuş olabileceği kısa barkod reddedilmez, uyarılır", async () => {
    // 8 haneli EAN ve baştaki sıfırı düşmüş UPC. Mağazanın kendi noktalı kodu da rastlantıyla böyle görünebilir.
    for (const code of ["40.170.725", "12.345.678.905", "10.200.308"]) {
      const result = await send(importProducts, products(`Çorap;Giyim;100;1;Gri;M;${code};;;;`));
      expect(result.preview!.rows[0], code).toMatchObject({ status: "new", isWarning: true, note: expect.stringContaining(`${code.replaceAll(".", "")} olmalı`) });
    }
    expect((await send(importProducts, products("Çorap;Giyim;100;1;Gri;M;10.200.300;;;;"))).preview!.rows[0].isWarning).toBeUndefined();
  });

  test("bozuğa benzese de kayıtlı stok kodu dosyada kabul edilir", async () => {
    await load(importProducts, products("Şapka;Giyim;100;10;Siyah;M;;SPK;;;"));
    await db.rows("update product_variants set sku = '1002.00' where sku = 'SPK'");
    expect(statuses(await send(importProducts, products("Şapka;Giyim;100;10;Siyah;M;;1002.00;;;")))).toEqual(["same"]);
  });

  test("dosyanın içindeki çelişki bulunur", async () => {
    const result = await send(importProducts, products(
      "Tayt;Giyim;300;10;Siyah;S;8690000000103;;;;",
      "Tayt;Giyim;350;10;Siyah;M;;;;;",
      "tayt;Giyim;300;10;siyah;s;;;;;",
      "Atlet;Giyim;200;10;Beyaz;S;8690000000103;;;;",
    ));
    expect(statuses(result)).toEqual(["new", "error", "error", "error"]);
    expect(notes(result)![1]).toMatch(/2\. satırda.*fiyat/i);
    expect(notes(result)![2]).toMatch(/2\. satırda/);
    expect(notes(result)![3]).toMatch(/2\. satırda/);
  });

  test("tek hatalı satır bütün dosyayı durdurur", async () => {
    const before = await variantCount();
    const file = products("Bone;Ekipman;90;20;Mavi;Tek;;;;;", "Gözlük;Ekipman;yok;20;Mavi;Tek;;;;;");
    const first = await send(importProducts, file);
    const result = await send(importProducts, file, first.preview!.seen);
    expect(result).toMatchObject({ ok: false, message: expect.stringMatching(/hatalı satır/) });
    expect(await variantCount()).toBe(before);
  });

  test("önizleme sonrası kayıtlar değiştiyse yazılmaz, yeni önizleme döner", async () => {
    const file = products("Havlu;Ekipman;150;20;Mavi;Tek;;;;;");
    const first = await send(importProducts, file);
    await db.rows("insert into products (name, category, price, vat_rate) values ('Havlu', 'Ekipman', 150, 20)");
    const result = await send(importProducts, file, first.preview!.seen);
    expect(result).toMatchObject({ ok: false, message: expect.stringMatching(/değişti/) });
    expect(result.preview).toBeDefined();
    expect(await db.value("select count(*)::int from product_variants v join products p on p.id = v.product_id where p.name = 'Havlu'")).toBe(0);
  });

  test("eksik sütun, boş, büyük ve satırı çok dosya reddedilir; tanınmayan sütun söylenir", async () => {
    expect(await send(importProducts, "Ürün adı;Renk\nŞort;Siyah")).toMatchObject({ ok: false, message: expect.stringMatching(/Kategori, Satış fiyatı \(KDV dahil\), KDV oranı, Beden/) });
    expect(await send(importProducts, header)).toMatchObject({ ok: false, message: expect.stringMatching(/satır yok/) });
    expect(await send(importProducts, "")).toMatchObject({ ok: false });
    expect(await send(importProducts, null)).toMatchObject({ ok: false, message: expect.stringMatching(/dosyası seçin/) });
    expect(await send(importProducts, products(...Array.from({ length: 2001 }, (_, n) => `Ürün ${n};Giyim;1;1;a;b;;;;;`)))).toMatchObject({ ok: false, message: expect.stringMatching(/2\.000 satır/) });
    expect(await send(importProducts, "x".repeat(950_000))).toMatchObject({ ok: false, message: expect.stringMatching(/büyük/) });
    const extra = await send(importProducts, `${header};Müşteri telefonu\nŞort;Giyim;100;10;Siyah;M;;;;;;0555`);
    expect(extra.preview!.ignored).toEqual(["Müşteri telefonu"]);
    expect(JSON.stringify(extra)).not.toContain("0555");
  });

  test("iki bin satırlık dosya tek seferde yüklenir", async () => {
    const file = products(...Array.from({ length: 2000 }, (_, n) => `Toplu ${Math.floor(n / 20)};Giyim;100;10;Renk ${n % 20};M;TOPLU${n};;;5;40`));
    const started = Date.now();
    expect(await load(importProducts, file)).toMatchObject({ ok: true });
    expect(Date.now() - started).toBeLessThan(15_000);
    expect(await db.value("select count(*)::int from product_variants where barcode like 'TOPLU%'")).toBe(2000);
    expect(await db.value("select sum(debit - credit)::text from journal_lines where account_code = '153'")).toBe(
      await db.value("select sum(stock_value)::text from variant_stock"));
  }, 40_000);
});

describe("sayım dosyası", () => {
  const counts = (...rows: string[]) => ["Barkod;Sayılan adet", ...rows].join("\n");
  let id: number;
  beforeEach(async () => {
    role = "warehouse";
    id = await newVariant(db);
    await openStock(db, id, 10, 100);
    await db.rows("update product_variants set barcode = 'B' || id, sku = 'S' || id where id = $1", [id]);
  });

  test("fark kadar hareket yazılır, önizleme eldekini ve farkı gösterir", async () => {
    const first = await send(importCounts, counts(`B${id};8`));
    expect(statuses(first)).toEqual(["change"]);
    expect(first.preview!.rows[0].cells.slice(1)).toEqual(["10", "0", "8", "−2"]);
    expect((await stock(db, id)).on_hand).toBe(10);
    expect(await send(importCounts, counts(`B${id};8`), first.preview!.seen)).toMatchObject({ ok: true });
    expect((await stock(db, id)).on_hand).toBe(8);
    expect(await db.rows("select type, quantity, actor from stock_movements where variant_id = $1 order by id desc limit 1", [id]))
      .toEqual([{ type: "count", quantity: -2, actor: "warehouse" }]);
    // Aynı dosya bir daha: fark kalmadı.
    expect(statuses(await send(importCounts, counts(`B${id};8`)))).toEqual(["same"]);
  });

  test("barkod yoksa stok koduyla, o da yoksa ürün, renk ve bedenle bulunur", async () => {
    const [variant] = await db.rows("select p.name, v.color, v.size from product_variants v join products p on p.id = v.product_id where v.id = $1", [id]);
    const file = (row: string) => `Barkod;Stok kodu;Ürün adı;Renk;Beden;Sayılan adet\n${row}`;
    expect(statuses(await send(importCounts, file(`;s${id};;;;9`)))).toEqual(["change"]);
    expect(statuses(await send(importCounts, file(`;;${String(variant.name).toUpperCase()};${variant.color};${variant.size};9`)))).toEqual(["change"]);
    expect(statuses(await send(importCounts, file(`="B${id}";;;;;9`)))).toEqual(["change"]);
  });

  test("indirilen liste hiç değiştirilmeden yüklenince her satır kendi ürününü bulur", async () => {
    const product = await db.value("insert into products (name, category, price, vat_rate) values ('Uyku tulumu,-5 derece', 'Ekipman', 900, 20) returning id");
    await db.rows("insert into product_variants (product_id, color, size, sku) values ($1, 'Siyah,-beyaz', '8-9', null), ($1, 'Mavi', '42,5', 'A,-1'), ($1, '=kırmızı', '10/12', null)", [product]);
    const variants = (await listCountableVariants()).slice(-20);
    const result = await send(importCounts, countList(variants));
    expect(result.preview!.rows.map((row) => row.cells[0])).toEqual(variants.map((variant) => `${variant.name}, ${variant.color}, ${variant.size}`));
    expect(new Set(notes(result))).toEqual(new Set(["Sayılmamış, atlanır."]));
  });

  test("bozulmuş stok kodu ürün yokmuş gibi değil, bozuk diye söylenir", async () => {
    const file = (row: string) => `Stok kodu;Sayılan adet\n${row}`;
    expect(notes(await send(importCounts, file("8,69E+12;5")))![0]).toMatch(/Stok kodu bozulmuş/);
    // Formdan elle yazılmış, bozuğa benzeyen kod kayıtlıysa bulunur.
    await db.rows("update product_variants set sku = '1001.00' where id = $1", [id]);
    expect(statuses(await send(importCounts, file("1001.00;9")))).toEqual(["change"]);
  });

  test("sayılan adet Excel'in sayı biçimiyle de okunur", async () => {
    for (const [written, read] of [["9,00", "9"], ["1.200", "1200"]]) {
      expect((await send(importCounts, counts(`B${id};${written}`))).preview!.rows[0].cells[3]).toBe(read);
    }
    for (const written of ["5.000", "0.500"]) expect(statuses(await send(importCounts, counts(`B${id};${written}`))), written).toEqual(["error"]);
  });

  test("sayılmayan satır atlanır, sıfır sayılan sıfırdır", async () => {
    const other = await newVariant(db);
    await openStock(db, other, 4, 100);
    await db.rows("update product_variants set barcode = 'B' || id where id = $1", [other]);
    const result = await send(importCounts, counts(`B${id};`, `B${other};0`));
    expect(statuses(result)).toEqual(["same", "change"]);
    expect(notes(result)![0]).toMatch(/sayılmamış/i);
  });

  test("bulunamayan, iki kez yazılan ve bozuk satır nedeniyle işaretlenir", async () => {
    const result = await send(importCounts, counts("YOKBOYLE;5", `B${id};5`, `B${id};6`, ";7"));
    expect(statuses(result)).toEqual(["error", "change", "error", "error"]);
    expect(notes(result)![0]).toMatch(/Kayıtlı ürün bulunamadı/);
    expect(notes(result)![2]).toMatch(/3\. satırda/);
    expect(notes(result)![3]).toMatch(/Barkod, stok kodu/);
    for (const counted of ["on", "-1", "2,5", "100001"]) {
      expect(notes(await send(importCounts, counts(`B${id};${counted}`)))![0]).toMatch(/Sayılan adet 0 ile/);
    }
  });

  test("hiç stok hareketi olmayan üründe önce açılış istenir", async () => {
    const empty = await newVariant(db);
    await db.rows("update product_variants set barcode = 'B' || id where id = $1", [empty]);
    const result = await send(importCounts, counts(`B${empty};5`));
    expect(statuses(result)).toEqual(["error"]);
    expect(notes(result)![0]).toMatch(/açılış stoku/i);
    expect(statuses(await send(importCounts, counts(`B${empty};0`)))).toEqual(["same"]);
  });

  test("sayılan, siparişe ayrılandan azsa uyarılır ama kaydedilir", async () => {
    const order = await newSale(db, await newChannel(db), [[id, 5]]);
    await approve(db, order);
    const first = await send(importCounts, counts(`B${id};3`));
    expect(first.preview!.rows[0].cells[2]).toBe("5");
    expect(notes(first)![0]).toMatch(/ayrılan/i);
    expect(first.preview!.rows[0].isWarning).toBe(true);
    expect(await send(importCounts, counts(`B${id};3`), first.preview!.seen)).toMatchObject({ ok: true });
  });

  test("önizlemeden sonra mal çıktıysa sayım yazılmaz, yeni önizleme gelir", async () => {
    const order = await newSale(db, await newChannel(db), [[id, 2]]);
    await approve(db, order);
    const first = await send(importCounts, counts(`B${id};10`));
    await ship(db, order);
    const result = await send(importCounts, counts(`B${id};10`), first.preview!.seen);
    expect(result).toMatchObject({ ok: false, message: expect.stringMatching(/değişti/) });
    expect(result.preview!.rows[0].cells[1]).toBe("8");
    expect((await stock(db, id)).on_hand).toBe(8);
  });

  test("yazma anında da eldeki yeniden kontrol edilir", async () => {
    await expect(db.rows("select import_counts($1, 'warehouse')", [JSON.stringify([{ variant_id: id, counted: 3, expected: 9 }])]))
      .rejects.toThrow(/stok değişti/i);
    expect((await stock(db, id)).on_hand).toBe(10);
  });

  test("depo sayım dosyasını yükler, ürün dosyasını yükleyemez", async () => {
    expect(await send(importProducts, products("Şort;Giyim;100;10;Siyah;M;;;;;"))).toEqual({ ok: false, message: "Bu işlem için yetkiniz yok." });
    role = "sales";
    expect(await send(importCounts, counts(`B${id};1`))).toEqual({ ok: false, message: "Bu işlem için yetkiniz yok." });
  });
});

describe("herkese açık demo", () => {
  const demo = testDb();
  beforeAll(async () => {
    await resetDemo(demo.pool.options.connectionString);
    await useDatabase(demo.pool.options.connectionString);
  });

  test("ziyaretçinin dosyası okunmaz, yerine örnek dosya yüklenir", async () => {
    const first = await send(importProducts, products("Ziyaretçinin ürünü;Giyim;100;10;Siyah;M;;;;;"));
    expect(first).toMatchObject({ ok: true });
    expect(JSON.stringify(first)).not.toContain("Ziyaretçinin");
    expect(statuses(first)!.every((status) => status === "new")).toBe(true);
    expect(await send(importProducts, null, first.preview!.seen)).toMatchObject({ ok: true });
    expect(await demo.value("select count(*)::int from products where name like 'Ziyaretçinin%'")).toBe(0);
    // İkinci kez yüklenince yeni bir şey çıkmaz.
    expect(statuses(await send(importProducts, null))!.every((status) => status === "same")).toBe(true);
  });

  test("örnek sayım dosyası farkları gösterir ve kaydedilir", async () => {
    const first = await send(importCounts, null);
    expect(statuses(first)).toContain("change");
    expect(statuses(first)).toContain("same");
    expect(statuses(first)).not.toContain("error");
    expect(await send(importCounts, null, first.preview!.seen)).toMatchObject({ ok: true });
  });
});
