import { sameKey } from "../actions/input";
import { countColumns, type CountableVariant } from "./counts";
import { toCsv } from "./csv";
import { productColumns } from "./products";

const titles = (columns: Record<string, { title: string }>) => Object.values(columns).map((column) => column.title);

const sampleRows = [
  ["Kaleci eldiveni", "Ekipman", "650,00", "20", "Mavi", "8", "2910000000014", "KE-MAV-8", "2", "6", "270,00"],
  ["Kaleci eldiveni", "Ekipman", "650,00", "20", "Mavi", "9", "2910000000021", "KE-MAV-9", "2", "8", "270,00"],
  ["Kaleci eldiveni", "Ekipman", "650,00", "20", "Mavi", "10", "2910000000038", "KE-MAV-10", "2", "5", "270,00"],
  ["Termal içlik", "Giyim", "540,00", "10", "Siyah", "M", "2910000000045", "TI-SYH-M", "3", "12", "215,50"],
  ["Termal içlik", "Giyim", "540,00", "10", "Siyah", "L", "2910000000052", "TI-SYH-L", "3", "10", "215,50"],
  ["Sırt çantası", "Ekipman", "1.150,00", "20", "Lacivert", "Tek beden", "2910000000069", "SC-LCV", "2", "4", "480,00"],
];
/** Demodaki örnek dosya, gerçek kurulumda indirilen şablon. Barkodlar mağaza içi kullanıma ayrılmış 2 ile başlar. */
export const sampleProducts = toCsv([titles(productColumns), ...sampleRows]);
/** Örnek dosyadaki barkodlar ve stok kodları, karşılaştırılacak yazılışla. */
export const sampleCodes = new Set(sampleRows.flatMap((row) => [row[6], row[7]]).map(sameKey));

/** Doldurulmak üzere indirilen liste. Eldeki adet yazmaz: sayan kişi rakamı bilmeden saymalı. */
export const countList = (variants: CountableVariant[], counted: (variant: CountableVariant, index: number) => string = () => "") =>
  toCsv([
    titles(countColumns),
    ...variants.map((variant, index) => [
      variant.barcode ?? "", variant.sku ?? "", variant.name, variant.color, variant.size, counted(variant, index),
    ]),
  ]);

/** Demodaki örnek sayım: rafta duran ilk beş varyant, ikisi eksik biri fazla sayılmış. */
export const sampleCounts = (variants: CountableVariant[]) =>
  countList(
    variants.filter((variant) => variant.on_hand > 2).slice(0, 5),
    (variant, index) => String(variant.on_hand + [0, -1, 0, 1, -2][index]),
  );
