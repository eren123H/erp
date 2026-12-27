import { describe, expect, test } from "vitest";
import { decode, parseCsv, toCsv } from "@/lib/import/csv";
import { readRows } from "@/lib/import/preview";

const cells = (text: string) => parseCsv(text).map((row) => row.cells);

describe("CSV okuma", () => {
  test("ayırıcı başlık satırından anlaşılır: noktalı virgül, virgül, sekme", () => {
    for (const separator of [";", ",", "\t"]) {
      expect(cells(`Barkod${separator}Adet\n123${separator}4`)).toEqual([["Barkod", "Adet"], ["123", "4"]]);
    }
  });

  test("Türkçe Excel'de virgül kuruş ayırır, sütun ayırmaz", () => {
    expect(cells("Ürün;Fiyat\nKrampon;1.250,50")).toEqual([["Ürün", "Fiyat"], ["Krampon", "1.250,50"]]);
  });

  test("tırnak içindeki ayırıcı, satır sonu ve çift tırnak korunur", () => {
    expect(cells('Ad;Not\n"Top; 5 numara";"iki\nsatır"\n"6"" boy";x')).toEqual([
      ["Ad", "Not"], ["Top; 5 numara", "iki\nsatır"], ['6" boy', "x"],
    ]);
  });

  test("satır numarası Excel'deki satırdır; boş satırlar atlanır ama sayılır", () => {
    expect(parseCsv('Ad;Adet\r\n\r\n;;\r\n"a\nb";1\r\nc;2\r\n').map((row) => row.line)).toEqual([1, 4, 6]);
  });

  test("Excel'in sep= satırı veri sayılmaz", () => {
    expect(cells("sep=,\nAd,Fiyat;TL\nTop,5")).toEqual([["Ad", "Fiyat;TL"], ["Top", "5"]]);
  });

  test("kapanmamış tırnak hangi satırda olduğu söylenerek reddedilir", () => {
    expect(() => parseCsv('Ad;Adet\nTop;1\n"Krampon;2')).toThrow(/3\. satır/);
  });

  test("yalnızca CR ile biten eski Mac dosyası da satırlara bölünür", () => {
    expect(cells("Ad;Adet\rTop;1\rBone;2")).toEqual([["Ad", "Adet"], ["Top", "1"], ["Bone", "2"]]);
  });

  test("boş dosya boş döner", () => {
    expect(cells("")).toEqual([]);
    expect(cells("\n\n;;\n")).toEqual([]);
  });
});

describe("dosyanın yazı kodlaması", () => {
  test("UTF-8, işaretli UTF-8 ve Excel'in eski Türkçe kodlaması aynı okunur", () => {
    const text = "Ürün;Renk\nÇim saha şortu;Gümüş, ığİŞ";
    const legacy = Uint8Array.from([...text].map((letter) =>
      ({ ğ: 0xf0, ı: 0xfd, ş: 0xfe, Ğ: 0xd0, İ: 0xdd, Ş: 0xde })[letter] ?? letter.charCodeAt(0)));
    expect(decode(new TextEncoder().encode(text))).toBe(text);
    expect(decode(new TextEncoder().encode(`\ufeff${text}`))).toBe(text);
    expect(decode(legacy)).toBe(text);
    expect(decode(Uint8Array.from([0xff, 0xfe, ...Buffer.from(text, "utf16le")]))).toBe(text);
  });

  test("Excel dosyasının kendisi yüklenirse ne yapılacağı söylenir", () => {
    expect(() => decode(Uint8Array.from([0x50, 0x4b, 0x03, 0x04]))).toThrow(/CSV UTF-8/);
  });
});

describe("CSV yazma", () => {
  test("barkod Excel'in bozmayacağı biçimde yazılır ve aynen geri okunur", () => {
    const file = toCsv([["Barkod", "Ad"], ["8690000000011", "Top"], ["00123", "-5 derece"]]);
    expect(file).toContain('="');
    const { rows } = readRows(file, { barcode: { title: "Barkod" }, name: { title: "Ad" } });
    expect(rows.map((row) => [row.barcode, row.name])).toEqual([["8690000000011", "Top"], ["00123", "-5 derece"]]);
  });

  test("8-9 gibi beden de korunur, Excel onu tarihe çeviremez", () => {
    const file = toCsv([["Beden"], ["8-9"], ["10/12"], ["42"], ["42,5"]]);
    expect(file).toContain('"=""8-9"""');
    expect(readRows(file, { size: { title: "Beden" } }).rows.map((row) => row.size)).toEqual(["8-9", "10/12", "42", "42,5"]);
  });

  test("Excel'in sayı sanacağı stok kodu da korunur", () => {
    for (const code of ["2301E42", "10e5", "101.002.042", "305.100"]) {
      const file = toCsv([["Stok kodu"], [code]]);
      expect(file, code).toContain(`=""${code}""`);
      expect(readRows(file, { sku: { title: "Stok kodu" } }).rows[0].sku).toBe(code);
    }
  });

  test("rakamın önünde kalan tek tırnak silinir, addaki kalır", () => {
    const { rows } = readRows("Barkod;Ad\n'8690000000011;'90 forması", { barcode: { title: "Barkod" }, name: { title: "Ad" } });
    expect(rows[0]).toMatchObject({ barcode: "8690000000011", name: "'90 forması" });
  });

  test("yazılan dosya aynen geri okunur", () => {
    const rows = [["Ad", "Not"], ["Top; 5", 'tırnak " var'], ["a\nb", ""]];
    expect(cells(toCsv(rows))).toEqual(rows);
  });

  test("formül gibi başlayan metin Excel'de çalışmaz", () => {
    for (const evil of ["=1+1", "+cmd", "-2", "@SUM(A1)", "\t=1"]) {
      expect(cells(toCsv([["Ad"], [evil]]))[1][0].startsWith("'")).toBe(true);
    }
    // Dosyayı virgülden bölen Excel'de ortadaki parça da hücre olur.
    expect(toCsv([["a,=1+1;-2,b"]])).toBe('"a, =1+1; -2,b"');
  });
});

describe("başlıklar", () => {
  const read = (header: string) => readRows(`${header}\n5;6`, {
    price: { title: "Satış fiyatı (KDV dahil)", aliases: ["Satış fiyatı"] },
    size: { title: "Beden" },
  });

  test("Türkçe harf, büyük küçük harf ve zararsız parantez farkı önemsizdir", () => {
    for (const header of ["SATIŞ FIYATI;BEDEN", "satis fiyati;beden", "Satış Fiyatı (TL);Beden (EU)", "Satış fiyatı (KDV dahil);Beden*",
      "Satış Fiyatı(KDV Dahil);Beden", "Satış Fiyatı (KDV Dahil, TL);Beden(EU)", "Satış fiyatı KDV dahil;Beden", "Satış fiyatı ₺;Beden",
      "Satış fiyatı (KDV'li);Beden", "SATIŞ FİYATI (KDVLİ);Beden", "Satış fiyatı (KDV’li);Beden (zorunlu)"]) {
      expect(read(header).rows[0], header).toMatchObject({ price: "5", size: "6" });
    }
  });

  test("anlamı değiştiren parantez atılmaz: sütun tanınmaz ve söylenir", () => {
    for (const title of ["Satış fiyatı (KDV hariç)", "Satış fiyatı (USD)", "Satış fiyatı ($)", "Satış fiyatı (€)", "Satış Fiyatı(KDV Hariç)",
      "Satış fiyatı (KDV'siz)", "Satış fiyatı (KDVsiz)", "Satış fiyatı (+KDV)", "Satış fiyatı (KDV hrç.)", "Satış fiyatı (Net)", "Satış fiyatı (Döviz)", "Satış fiyatı (Liste)"]) {
      // Zorunlu sütunda "yok", isteğe bağlı sütunda "okunsun mu" denir; ikisinde de dosya durur.
      expect(() => readRows(`${title};Beden\n5;6`, { price: { title: "Satış fiyatı", required: true }, size: { title: "Beden" } }), title).toThrow(/sütunlar yok: Satış fiyatı/);
      expect(() => read(`${title};Beden`), title).toThrow(`“${title}” sütunu “Satış fiyatı (KDV dahil)” olarak okunsun mu`);
    }
    expect(read("Satış fiyatı USD;Beden")).toMatchObject({ rows: [{ price: "", size: "6" }], ignored: ["Satış fiyatı USD"] });
  });

  test("tanınmayan eki olan sütun, daha zayıf adlı sütuna yerini sessizce bırakmaz", () => {
    const both = (header: string) => readRows(`${header}\n5;6`, { name: { title: "Ürün adı", aliases: ["Ürün"], required: true } });
    expect(() => both("Ürün;Ürün adı (Web)")).toThrow(/“Ürün adı \(Web\)” sütunu “Ürün adı” olarak okunsun mu/);
    // Tam adı tutan sütun varsa ekli olan yalnızca fazladır.
    expect(both("Ürün adı;Ürün adı (İngilizce)")).toMatchObject({ rows: [{ name: "5" }], ignored: ["Ürün adı (İngilizce)"] });
    expect(both("Ürün;Ürün (kod)")).toMatchObject({ rows: [{ name: "5" }], ignored: ["Ürün (kod)"] });
  });

  test("aynı sayılan iki başlık dosyadaki yazılışlarıyla söylenir, farklı olan ikisi karışmaz", () => {
    expect(() => read("Satış fiyatı;Beden;Beden (EU)")).toThrow(/“Beden” ve “Beden \(EU\)”/);
    expect(read("Satış fiyatı;Beden;Beden (UK)")).toMatchObject({ rows: [{ size: "6" }], ignored: ["Beden (UK)"] });
  });

  test("bozuk başlık ve hücre sunucuyu oyalamaz", () => {
    const started = Date.now();
    readRows(`Beden;${"(".repeat(200_000)}\n5;6`, { size: { title: "Beden" } });
    readRows(`Beden\n5${" \u0001".repeat(200_000)}TL`, { size: { title: "Beden" } });
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});
