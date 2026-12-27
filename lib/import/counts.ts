import { sameKey, toBarcode, toFileInteger, unbrokenSku } from "../actions/input";
import { signed } from "../format";
import { collector, makePreview, readRows, type FileColumn, type PreviewRow } from "./preview";

export const countColumns = {
  barcode: { title: "Barkod" },
  sku: { title: "Stok kodu" },
  name: { title: "Ürün adı", aliases: ["Ürün"] },
  color: { title: "Renk" },
  size: { title: "Beden" },
  counted: { title: "Sayılan adet", aliases: ["Sayılan", "Sayım"], required: true },
} satisfies Record<string, FileColumn>;

export type CountableVariant = {
  id: number;
  name: string;
  color: string;
  size: string;
  barcode: string | null;
  sku: string | null;
  on_hand: number;
  reserved: number;
  has_movement: boolean;
};

/** expected: önizlemede görülen eldeki adet. Yazma anında tutmazsa arada mal girmiş ya da çıkmıştır. */
export type CountLine = { variant_id: number; counted: number; expected: number };

/** Sayım dosyasını stokla karşılaştırır. Dosyada olmayan ürünlere dokunulmaz. */
export function checkCounts(text: string, variants: CountableVariant[]) {
  const file = readRows(text, countColumns);
  const nameKey = (row: { name: string; color: string; size: string }) => [row.name, row.color, row.size].map(sameKey).join("|");
  const index = new Map<string, CountableVariant>();
  for (const variant of variants) {
    index.set(`name|${nameKey(variant)}`, variant);
    if (variant.barcode) index.set(`barcode|${sameKey(variant.barcode)}`, variant);
    if (variant.sku) index.set(`sku|${sameKey(variant.sku)}`, variant);
  }
  const seen = new Map<number, number>();
  const lines: CountLine[] = [];

  const rows = file.rows.map((row): PreviewRow => {
    const { errors, read } = collector();
    const written = [row.name, row.color, row.size].filter(Boolean).join(", ") || row.barcode || row.sku;
    const result = (status: PreviewRow["status"], note: string, cells = [written, "", "", row.counted, ""]): PreviewRow =>
      ({ line: row.line, status, cells, note });

    // Barkod varsa o, yoksa stok kodu, o da yoksa ürün adı, renk ve beden.
    const barcode = row.barcode ? read(() => toBarcode(row.barcode)) : null;
    if (barcode === undefined) return result("error", errors.join(" "));
    const hasNames = row.name && row.color && row.size;
    if (!barcode && !row.sku && !hasNames) return result("error", "Barkod, stok kodu ya da ürün adı, renk ve beden yazılmalı.");
    const variant = index.get(barcode ? `barcode|${sameKey(barcode)}` : row.sku ? `sku|${sameKey(row.sku)}` : `name|${nameKey(row)}`);
    if (!variant) {
      if (!barcode && row.sku) read(() => unbrokenSku(row.sku));
      return result("error", errors[0] ?? "Kayıtlı ürün bulunamadı.");
    }

    const label = `${variant.name}, ${variant.color}, ${variant.size}`;
    const cells = (counted: string, difference: string) => [label, String(variant.on_hand), String(variant.reserved), counted, difference];
    if (seen.has(variant.id)) return result("error", `Bu ürün ${seen.get(variant.id)}. satırda da var.`, cells(row.counted, ""));
    if (row.counted === "") return result("same", "Sayılmamış, atlanır.", cells("", ""));
    const counted = read(() => toFileInteger(row.counted, "Sayılan adet", 0, 100_000));
    if (counted === undefined) return result("error", errors.join(" "), cells(row.counted, ""));
    seen.set(variant.id, row.line);

    const difference = counted - variant.on_hand;
    const full = cells(String(counted), signed(difference));
    if (difference === 0) return result("same", "Fark yok.", full);
    if (!variant.has_movement) return result("error", "Bu ürüne hiç stok girilmemiş. Önce açılış stoku yazın ya da mal kabul yapın.", full);
    lines.push({ variant_id: variant.id, counted, expected: variant.on_hand });
    if (counted >= variant.reserved) return result("change", "", full);
    return { ...result("change", "Siparişlere ayrılandan az sayılmış, bir sipariş karşılanamayabilir.", full), isWarning: true };
  });

  const preview = makePreview({
    columns: [{ title: "Ürün" }, { title: "Eldeki", isNumber: true }, { title: "Ayrılan", isNumber: true, isExtra: true }, { title: "Sayılan", isNumber: true }, { title: "Fark", isNumber: true }],
    rows,
    ignored: file.ignored,
  }, lines);
  return { preview, lines };
}
