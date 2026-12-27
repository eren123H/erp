import { dottedBarcode, isExcelError, sameKey, toBarcode, toFileInteger, toPrice, toText, toVatRate, unbrokenSku } from "../actions/input";
import { InputError } from "../actions/run";
import { money, percent } from "../format";
import { collector, makePreview, readRows, type FileColumn, type PreviewRow } from "./preview";

export const productColumns = {
  name: { title: "Ürün adı", aliases: ["Ürün"], required: true },
  category: { title: "Kategori", required: true },
  price: { title: "Satış fiyatı (KDV dahil)", aliases: ["Fiyat (KDV dahil)", "Satış fiyatı", "Fiyat"], required: true },
  vat_rate: { title: "KDV oranı", aliases: ["KDV (oran)", "KDV"], required: true },
  color: { title: "Renk", required: true },
  size: { title: "Beden", required: true },
  barcode: { title: "Barkod" },
  sku: { title: "Stok kodu" },
  reorder_level: { title: "Kritik sınır" },
  quantity: { title: "Açılış adedi", aliases: ["Adet"] },
  unit_cost: { title: "Birim maliyet (KDV hariç)", aliases: ["Maliyet (KDV hariç)", "Birim maliyet", "Maliyet"] },
} satisfies Record<string, FileColumn>;

/** Programda kayıtlı bir varyant. has_movement: geri alınmamış stok hareketi varsa açılış yazılamaz. */
export type KnownVariant = {
  name: string;
  color: string;
  size: string;
  barcode: string | null;
  sku: string | null;
  reorder_level: number;
  has_movement: boolean;
};
export type KnownProduct = { name: string; category: string; price: string; vat_rate: string };

type Terms = { name: string; category: string; price: string; vat_rate: string };
/** Veritabanına giden satır. Tutarlar metindir. */
export type ProductLine = Terms & {
  color: string;
  size: string;
  barcode: string | null;
  sku: string | null;
  reorder_level: number;
  quantity: number | null;
  unit_cost: string | null;
};

/** "₺2.200,00" ve "%10" gibi Excel'in biçimlediği değerlerin işaretini atar. */
const plain = (value: string) => value.replace(/^[₺%]\s*|\s*(TL|[₺%])$/gi, "");
const sameNumber = (a: string, b: string) => Number(a) === Number(b); // yalnızca eşit mi diye bakar, hesap yapmaz
/** "1100.5" → "1100.50". Önizlemede kayıtlı tutarlar gibi görünsün diye; hesap yapmaz. */
const twoDecimals = (amount: string) => amount.replace(/^(\d+)\.?(\d*)$/, (_, whole, part) => `${whole}.${part.padEnd(2, "0")}`);
/** Kuruş olarak tam sayı. Yalnızca uyarı için karşılaştırılır; tutarlar SQL'de hesaplanır. */
const cents = (amount: string) => BigInt(twoDecimals(amount).replace(".", ""));

const months = "oca|şub|mar|nis|may|haz|tem|ağu|eyl|eki|kas|ara|jan|feb|apr|jun|jul|aug|sep|oct|nov|dec";
/** Excel'in tarihe çevirdiği beden: 8-9 yerine "09.Ağu", "Eki.42", "8.09.2026", "8.09.26" ya da "2026-09-08". */
const dateSize = new RegExp(
  `^\\d{1,2}[-. ](${months})$|^(${months})[-. ]\\d{2}$|^\\d{1,2}[-./](0?\\d|1[0-2])[-./](\\d{4}|2\\d)$|^\\d{4}-\\d{2}-\\d{2}$`, "iu");

/** Dosyadaki yazı. Formülü bozuk hücrenin "#YOK" yazısı ürün adı ya da renk diye kaydedilmesin. */
function toCell(value: string, label: string, max: number, min = 0): string {
  if (isExcelError(value)) throw new InputError(`${label} yerine Excel hatası (${value}) yazıyor.`);
  return toText(value, label, max, min);
}

/** Aynı ürünün iki yazılışı arasındaki farkların adı. */
const differences = (a: Terms, b: Terms) => [
  ...(sameNumber(a.price, b.price) ? [] : ["fiyat"]),
  ...(sameNumber(a.vat_rate, b.vat_rate) ? [] : ["KDV"]),
  ...(sameKey(a.category) === sameKey(b.category) ? [] : ["kategori"]),
];

/**
 * Ürün dosyasını kayıtlarla karşılaştırır. Her satır bir varyanttır; aynı adlı satırlar tek ürün olur.
 * Kayıtlı varyantta yalnızca boş barkod, boş stok kodu ve hiç yazılmamış açılış dolar: aynı dosya
 * ikinci kez yüklenince hiçbir şey değişmez.
 */
export function checkProducts(text: string, products: KnownProduct[], variants: KnownVariant[]) {
  const file = readRows(text, productColumns);
  const variantKey = (row: { name: string; color: string; size: string }) => [row.name, row.color, row.size].map(sameKey).join("|");
  const knownProducts = new Map(products.map((product) => [sameKey(product.name), product]));
  const knownVariants = new Map(variants.map((variant) => [variantKey(variant), variant]));
  const byBarcode = new Map(variants.filter((variant) => variant.barcode).map((variant) => [sameKey(variant.barcode!), variant]));
  // Bir ürünün rengi ve bedeni ilk nasıl yazıldıysa öyle kalır: "siyah" sonradan "Siyah"tan ayrı renk olmaz.
  const spellings = new Map<string, string>();
  const firstSpelling = (product: string, kind: "color" | "size", value: string) => {
    const key = [sameKey(product), kind, sameKey(value)].join("|");
    if (!spellings.has(key)) spellings.set(key, value);
    return spellings.get(key)!;
  };
  for (const variant of variants) {
    firstSpelling(variant.name, "color", variant.color);
    firstSpelling(variant.name, "size", variant.size);
  }
  const knownSizes = new Set(variants.map((variant) => [variant.name, variant.size].map(sameKey).join("|")));
  const bySku = new Map(variants.filter((variant) => variant.sku).map((variant) => [sameKey(variant.sku!), variant]));

  // Dosyada daha önce geçenler ve geçtikleri satır.
  const seenProducts = new Map<string, { line: number; terms: Terms }>();
  const seenVariants = new Map<string, number>();
  const seenCodes = new Map<string, number>();
  const lines: ProductLine[] = [];

  const rows = file.rows.map((row): PreviewRow => {
    const { errors, read } = collector();
    const name = read(() => toCell(row.name, "Ürün adı", 80, 2));
    const category = read(() => toCell(row.category, "Kategori", 40, 2));
    const price = read(() => toPrice(plain(row.price), "Satış fiyatı"));
    const vatRate = read(() => toVatRate(plain(row.vat_rate)));
    const color = read(() => toCell(row.color, "Renk", 30));
    const isKnownSize = knownSizes.has([row.name, row.size].map(sameKey).join("|")); // üründe kayıtlı beden, tarihe ya da sayıya benzese de doğrudur
    const size = read(() => {
      if (!isKnownSize && dateSize.test(row.size)) {
        throw new InputError(`Excel bedeni tarihe çevirmiş (${row.size}). Sütunu Metin biçimine çevirip bedeni yeniden yazın.`);
      }
      if (!isKnownSize && /^\d+[.,]\d*0$/.test(row.size)) {
        throw new InputError(`Beden sayı biçiminde yazılmış (${row.size}). Excel'de sütunu Metin biçimine çevirip ${row.size.replace(/[.,]?0+$/, "")} yazın.`);
      }
      return toCell(row.size, "Beden", 15);
    });
    const barcode = row.barcode ? read(() => toBarcode(row.barcode)) : null;
    // Bozuğa benzeyen kod kayıtlıysa mağazanın kendi kodudur.
    const sku = row.sku ? read(() => toText(bySku.has(sameKey(row.sku)) ? row.sku : unbrokenSku(row.sku), "Stok kodu", 40)) : null;
    const reorderLevel = row.reorder_level ? read(() => toFileInteger(row.reorder_level, "Kritik sınır", 0, 10_000)) : 3;
    const quantity = row.quantity ? read(() => toFileInteger(row.quantity, "Açılış adedi", 0, 100_000)) : 0;
    const unitCost = quantity ? read(() => {
      if (!row.unit_cost) throw new InputError("Açılış adedi varsa KDV hariç birim maliyet de yazılmalı.");
      return toPrice(plain(row.unit_cost), "Birim maliyet");
    }) : null;

    const codes = (first: string | null, second: string | null) => [first, second].filter(Boolean).join("\n");
    const cells = [
      [row.name, row.color, row.size].filter(Boolean).join(", "),
      codes(row.barcode, row.sku),
      price ? money(twoDecimals(price)) : row.price,
      vatRate ? percent(vatRate) : row.vat_rate,
      row.quantity && String(quantity ?? row.quantity),
      unitCost ? money(twoDecimals(unitCost)) : row.unit_cost,
    ];
    const result = (status: PreviewRow["status"], note: string): PreviewRow => ({ line: row.line, status, cells, note });
    if (name === undefined || category === undefined || price === undefined || vatRate === undefined || color === undefined
      || size === undefined || barcode === undefined || sku === undefined || reorderLevel === undefined
      || quantity === undefined || unitCost === undefined) return result("error", errors.join(" "));

    const key = variantKey({ name, color, size });
    const known = knownVariants.get(key);
    const terms: Terms = { name, category, price, vat_rate: vatRate };
    const earlier = seenProducts.get(sameKey(name));
    const product = knownProducts.get(sameKey(name));

    if (seenVariants.has(key)) errors.push(`Bu ürün, renk ve beden ${seenVariants.get(key)}. satırda da var.`);
    const gap = earlier ? differences(earlier.terms, terms) : [];
    if (gap.length) errors.push(`Aynı ürün ${earlier!.line}. satırda farklı yazılmış: ${gap.join(", ")}.`);
    for (const [label, code, owners] of [["Barkod", barcode, byBarcode], ["Stok kodu", sku, bySku]] as const) {
      if (!code) continue;
      const owner = owners.get(sameKey(code));
      const mark = `${label}|${sameKey(code)}`;
      if (owner && owner !== known) errors.push(`${label} başka bir üründe kayıtlı: ${owner.name}, ${owner.color}, ${owner.size}.`);
      if (seenCodes.has(mark)) errors.push(`${label} ${seenCodes.get(mark)}. satırda da var.`);
      else seenCodes.set(mark, row.line);
    }
    seenVariants.set(key, seenVariants.get(key) ?? row.line);
    if (!earlier) seenProducts.set(sameKey(name), { line: row.line, terms });
    if (errors.length) return result("error", errors.join(" "));

    const canOpen = quantity > 0 && !known?.has_movement;
    const fills = {
      barcode: known?.barcode ? null : barcode,
      sku: known?.sku ? null : sku,
      quantity: canOpen ? quantity : null,
      unit_cost: canOpen ? unitCost : null,
    };
    // Ürün adı, renk ve beden kayıttaki, yoksa dosyadaki ilk yazılışla gider.
    const base = product ?? earlier?.terms ?? terms;
    const line: ProductLine = {
      name: base.name, category: base.category, price: base.price, vat_rate: base.vat_rate,
      color: known?.color ?? firstSpelling(name, "color", color), size: known?.size ?? firstSpelling(name, "size", size),
      reorder_level: reorderLevel, ...fills,
    };
    // Önizleme kaydedilecek olanı gösterir.
    cells[0] = [line.name, line.color, line.size].join(", ");
    cells[1] = codes(known?.barcode ?? barcode, known?.sku ?? sku);

    const stays = [
      ...(product ? differences(product, terms) : []),
      ...(known?.barcode && barcode && sameKey(known.barcode) !== sameKey(barcode) ? ["barkod"] : []),
      ...(known?.sku && sku && sameKey(known.sku) !== sameKey(sku) ? ["stok kodu"] : []),
      ...(known && row.reorder_level && known.reorder_level !== reorderLevel ? ["kritik sınır"] : []),
    ];
    const added = [known && fills.barcode && "barkodu", known && fills.sku && "stok kodu"].filter(Boolean).join(" ve ");
    const isCostly = canOpen && unitCost !== null && cents(unitCost) > cents(price);
    const undotted = fills.barcode && dottedBarcode(fills.barcode);
    const status = !known ? "new" : added || canOpen ? "change" : "same";
    const note = [
      status === "same" && "Zaten kayıtlı.",
      !known && product && "Kayıtlı ürüne eklenir.",
      added && `Eksik ${added} eklenir.`,
      canOpen && `${quantity} adet açılış stoku yazılır.`,
      isCostly && "Birim maliyet satış fiyatından yüksek, doğru mu?",
      undotted && `Barkoddaki noktaları Excel koyduysa ${undotted} olmalı.`,
      quantity > 0 && !canOpen && "Açılış yeniden yazılmaz.",
      stays.length > 0 && `Dosyada farklı olan ${stays.join(", ")} değişmez.`,
    ].filter(Boolean).join(" ");
    if (status !== "same") lines.push(line);
    return { ...result(status, note), ...((isCostly || undotted) && { isWarning: true }) };
  });

  const preview = makePreview({
    columns: [{ title: "Ürün" }, { title: "Kodlar", isExtra: true }, { title: "Fiyat (TL)", isNumber: true, isExtra: true }, { title: "KDV", isNumber: true, isExtra: true }, { title: "Adet", isNumber: true }, { title: "Maliyet (TL)", isNumber: true }],
    rows,
    ignored: file.ignored,
  }, lines);
  return { preview, lines };
}
