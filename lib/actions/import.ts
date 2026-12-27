"use server";

import { call } from "../db";
import { checkCounts } from "../import/counts";
import { readFile, type ImportResult, type Preview } from "../import/preview";
import { checkProducts } from "../import/products";
import { sampleCounts, sampleProducts } from "../import/samples";
import { listCountableVariants, listKnownProducts } from "../queries/import";
import { isDemo } from "../settings";
import { InputError, run } from "./run";

/**
 * İki adımlı yükleme, tek işlemde. İlk çağrı yalnızca önizleme döndürür. Kullanıcı onaylayınca aynı
 * dosya, gördüğü önizlemenin özetiyle (seen) yeniden gelir; dosya baştan denetlenir ve ancak sonuç
 * onun gördüğüyle aynıysa yazılır. Dosyanın aslı hiçbir yerde saklanmaz.
 */
async function confirmThenWrite(
  form: FormData,
  { preview, lines }: { preview: Preview; lines: unknown[] },
  write: () => Promise<{ message: string; href: string }>,
): Promise<ImportResult> {
  const seen = form.get("seen");
  if (seen === null) return { ok: true, message: "Önizleme hazır.", preview };
  if (seen !== preview.seen) {
    return { ok: false, message: "Önizlemeden sonra kayıtlar değişti. Yeni hali aşağıda, bakıp yeniden onaylayın.", preview };
  }
  if (preview.rows.some((row) => row.status === "error")) {
    return { ok: false, message: "Dosyada hatalı satır var, hiçbiri kaydedilmedi.", preview };
  }
  if (lines.length === 0) throw new InputError("Dosyada kaydedilecek yeni bilgi yok.");
  return { ok: true, ...(await write()) };
}

/** Ürünler, varyantlar ve açılış stoku. Herkese açık demoda ziyaretçinin dosyası hiç okunmaz. */
export async function importProducts(_: ImportResult | null, form: FormData): Promise<ImportResult> {
  return run("products.edit", async (role) => {
    const text = (await isDemo()) ? sampleProducts : await readFile(form);
    const checked = checkProducts(text, await listKnownProducts(), await listCountableVariants());
    return confirmThenWrite(form, checked, async () => {
      const added = await call<number>("import_products", [JSON.stringify(checked.lines), role]);
      return {
        message: added > 0 ? `${added} varyant eklendi.` : "Eksik bilgiler tamamlandı.",
        href: "/products",
      };
    });
  });
}

/** Sayım: yalnızca dosyada yazan ürünlerin farkı işlenir. */
export async function importCounts(_: ImportResult | null, form: FormData): Promise<ImportResult> {
  return run("stock.adjust", async (role) => {
    const demo = await isDemo();
    const given = demo ? null : await readFile(form);
    const variants = await listCountableVariants();
    const checked = checkCounts(given ?? sampleCounts(variants), variants);
    return confirmThenWrite(form, checked, async () => {
      await call("import_counts", [JSON.stringify(checked.lines), role]);
      return { message: `Sayım kaydedildi, ${checked.lines.length} üründe fark stoka işlendi.`, href: "/products" };
    });
  });
}
