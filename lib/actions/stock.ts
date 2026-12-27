"use server";

import { call, query, queryOne } from "../db";
import { sampleCodes } from "../import/samples";
import { can } from "../permissions";
import { isDemo } from "../settings";
import { id, integer, optional, optionalText, price, sameKey, text, toBarcode, toVatRate } from "./input";
import { InputError, run, type ActionResult } from "./run";

type Previous = ActionResult | null;

export async function recordCount(_: Previous, form: FormData) {
  return run("stock.adjust", async (role) => {
    const movement = await call<number | null>("record_count", [
      id(form, "variant_id"),
      integer(form, "counted", "Sayılan adet"),
      optionalText(form, "note", "Not"),
      role,
    ]);
    return { message: movement ? "Sayım kaydedildi, fark stoka işlendi." : "Sayım eldekiyle aynı, kayıt gerekmedi." };
  });
}

export async function recordDamage(_: Previous, form: FormData) {
  return run("stock.adjust", async (role) => {
    await call("record_damage", [
      id(form, "variant_id"),
      integer(form, "quantity", "Hasarlı adet", 1),
      optionalText(form, "note", "Not"),
      role,
    ]);
    return { message: "Hasar yazıldı, stoktan düşüldü." };
  });
}

export async function reverseMovement(_: Previous, form: FormData) {
  return run("stock.adjust", async (role, viewer) => {
    const movement = await queryOne<{ type: string }>("select type from stock_movements where id = $1", [id(form)]);
    if (movement?.type === "opening" && !can(viewer, "products.edit")) {
      throw new InputError("Açılış stokunu yalnızca yönetici geri alabilir.");
    }
    await call("reverse_movement", [id(form), role]);
    return { message: "Ters kayıt yazıldı." };
  });
}

export async function recordOpening(_: Previous, form: FormData) {
  return run("products.edit", async (role) => {
    await call("record_opening", [
      id(form, "variant_id"),
      integer(form, "quantity", "Açılış adedi", 1),
      price(form, "unit_cost", "Birim maliyet"),
      role,
    ]);
    return { message: "Açılış stoku kaydedildi." };
  });
}

const unit = String.raw`(?= ?(?:l|lt|litre|ml|kg|gr?|cm|mm|m)(?!\p{L}))`;
/** Kesin küsurat: "42,5", "8,5 US", "0,75 L". "3-4,5-6" iki yaş aralığıdır, oradaki virgül değildir. */
const decimals = new RegExp(
  String.raw`(?<![\d,./-])\d{1,2},5(?![\d.]|,\d)|(?<![\d,])\d{1,2},5(?![\d./-]|,\d)|(?<![\d,])(?:\d,\d{1,2}|\d\d,\d)${unit}`, "giu");
/** Küsurat da olabilir, iki beden de. "4.5,5,5.5" ile "3-4,5-6" ise belirlidir. */
const unclearComma = new RegExp([
  String.raw`\d+,\d{1,2}${unit}`, // 0,75 L
  String.raw`(?<!\d|\d\.|[/-])\d,5(?!\d|\.\d)|(?<!\d|\d\.)\d,5(?!\d|\.\d|[/-])`, // 8,5
  String.raw`(?<![\d./-])(?:\d\d,[1-46-9]|\d,[27]5)(?![\d\p{L}./-])`, // 40,6 ve 1,25
].join("|"), "iu");
/** Araya virgül konmamış bedenler: "40 40,5 41", "S M L", "39-42 43-46". "42 2/3" ve "1 L" böyle değildir. */
const spacedSizes = new RegExp([
  String.raw`^\d{1,3}([.,]\d{1,2})?( \d{1,3}([.,]\d{1,2})?)+$`,
  String.raw`^\d+-\d+( \d+-\d+)+$|^\d+/\d+( \d+/\d+)+$`,
  String.raw`^\d?X*[SML](/\d?X*[SML])?( \d?X*[SML](/\d?X*[SML])?)+$`,
].join("|"), "i");

/**
 * Bedenleri ayırır. "42,5" tek numaradır, "3,4,5" üç numara. "8, 8,5, 9" iki türlü okunabilir; tahmin edilmez,
 * çünkü yanlış açılan beden silinemez. Noktalı virgül kullanıldıysa rakamlar arasındaki virgül küsurat olmalıdır.
 */
function splitSizes(value: string): string[] {
  const parts = value.replace(/(?<=\d)\.$/, "").split(";");
  const isListed = parts.length > 1;
  const sizes = parts.flatMap((part) => {
    if (isListed && !part.replace(decimals, "").includes(",")) return [part];
    const unclear = isListed ? /\d+,\d+/.exec(part) : unclearComma.exec(part.replace(/(?<!\d)(3,4,5|4,5,6)(?!\d|[,.]5(?!\d))/g, ""));
    if (unclear) {
      throw new InputError(`“${unclear[0]}” tek beden mi, iki ayrı beden mi belli değil. Bedenleri noktalı virgülle ayırın, küsuratı noktayla yazın: 8; 8.5; 9`);
    }
    return part.split(/,(?!5(?!\d))|(?<!\d\d),/);
  });
  const spaced = sizes.map((size) => size.trim()).find((size) => spacedSizes.test(size));
  if (spaced) throw new InputError(`Bedenleri ayırarak yazın: ${spaced.replaceAll(" ", spaced.includes(",") ? "; " : ", ")}`);
  return sizes;
}

export async function createProduct(_: Previous, form: FormData) {
  return run("products.edit", async () => {
    const list = (name: string, label: string, split: (value: string) => string[]) => {
      const items = split(text(form, name, label, 200)).map((item) => item.trim()).filter(Boolean);
      const keys = items.map(sameKey);
      const unique = items.filter((_, index) => keys.indexOf(keys[index]) === index);
      if (unique.length === 0) throw new InputError(`${label} boş olamaz.`);
      if (unique.length > 15) throw new InputError(`${label} en fazla 15 tane olabilir.`);
      return unique;
    };
    const values = [
      text(form, "name", "Ürün adı"),
      text(form, "category", "Kategori", 40),
      price(form, "price", "Satış fiyatı"),
      toVatRate(form.get("vat_rate")),
    ];
    const colors = list("colors", "Renkler", (value) => value.split(/[,;]/));
    const sizes = list("sizes", "Bedenler", splitSizes);
    // Tek sorgu, tek işlem: ürün ve bütün varyantları birlikte oluşur.
    const row = await queryOne<{ product_id: number }>(
      `with product as (
         insert into products (name, category, price, vat_rate) values ($1, $2, $3, $4) returning id
       )
       insert into product_variants (product_id, color, size, reorder_level)
       select product.id, color, size, $7
         from product, unnest($5::text[]) as color, unnest($6::text[]) as size
       returning product_id`,
      [...values, colors, sizes, integer(form, "reorder_level", "Kritik sınır", 0, 10_000)],
    );
    return { message: "Ürün eklendi.", href: `/products/${row!.product_id}` };
  });
}

export async function updateProduct(_: Previous, form: FormData) {
  return run("products.edit", async () => {
    const name = text(form, "name", "Ürün adı");
    // Demoda örnek dosyadaki ürünün adı değişirse sonraki ziyaretçinin dosyası "başka üründe kayıtlı" der.
    if (await isDemo()) {
      const [sample] = await query(
        `select 1 from products p join product_variants v on v.product_id = p.id
          where p.id = $1 and same_key(p.name) <> same_key($2) and (same_key(v.barcode) = any($3) or same_key(v.sku) = any($3))`,
        [id(form), name, [...sampleCodes]],
      );
      if (sample) throw new InputError("Bu ürün demodaki örnek dosyada geçiyor, adı değişmez. Fiyatını ve kategorisini değiştirebilirsiniz.");
    }
    const updated = await query(
      "update products set name = $2, category = $3, price = $4, vat_rate = $5 where id = $1 returning id",
      [id(form), name, text(form, "category", "Kategori", 40), price(form, "price", "Satış fiyatı"), toVatRate(form.get("vat_rate"))],
    );
    if (updated.length === 0) throw new InputError("Ürün bulunamadı.");
    return { message: "Ürün güncellendi. Eski siparişler eski fiyat ve KDV ile kalır." };
  });
}

/**
 * Barkod ve stok kodu, ikisi de boş kalabilir. Demoda örnek dosyanın kodları elle yazılamaz: yazılsaydı
 * sonraki ziyaretçinin örnek dosyası "başka üründe kayıtlı" derdi. variantId: kodu değişen varyant.
 */
async function codes(form: FormData, variantId: number | null = null) {
  const barcode = optional(form, "barcode", () => toBarcode(form.get("barcode")));
  const sku = optionalText(form, "sku", "Stok kodu", 40);
  const isReserved = (code: string | null, own?: string | null) => code !== null && sampleCodes.has(sameKey(code)) && code !== own;
  if ((isReserved(barcode) || isReserved(sku)) && (await isDemo())) {
    // Örnek dosyadan gelen varyant kendi kodunu taşımaya devam edebilir.
    const own = await queryOne<{ barcode: string | null; sku: string | null }>("select barcode, sku from product_variants where id = $1", [variantId]);
    if (isReserved(barcode, own?.barcode) || isReserved(sku, own?.sku)) {
      throw new InputError("Bu kod demodaki örnek dosyaya ayrılmış. Başka bir kod yazın.");
    }
  }
  return [barcode, sku];
}

export async function addVariant(_: Previous, form: FormData) {
  return run("products.edit", async () => {
    const productId = id(form, "product_id");
    const row = await queryOne<{ id: number }>(
      "insert into product_variants (product_id, color, size, reorder_level, barcode, sku) values ($1, $2, $3, $4, $5, $6) returning id",
      [productId, text(form, "color", "Renk", 30), text(form, "size", "Beden", 15), integer(form, "reorder_level", "Kritik sınır", 0, 10_000), ...(await codes(form))],
    );
    return { message: "Varyant eklendi.", href: `/products/${productId}?variant=${row!.id}` };
  });
}

export async function updateVariantCodes(_: Previous, form: FormData) {
  return run("products.edit", async () => {
    const variantId = id(form, "variant_id");
    const updated = await query("update product_variants set barcode = $2, sku = $3 where id = $1 returning id", [
      variantId,
      ...(await codes(form, variantId)),
    ]);
    if (updated.length === 0) throw new InputError("Ürün bulunamadı.");
    return { message: "Barkod ve stok kodu güncellendi." };
  });
}

export async function updateReorderLevel(_: Previous, form: FormData) {
  return run("products.edit", async () => {
    const updated = await query("update product_variants set reorder_level = $2 where id = $1 returning id", [
      id(form, "variant_id"),
      integer(form, "reorder_level", "Kritik sınır", 0, 10_000),
    ]);
    if (updated.length === 0) throw new InputError("Ürün bulunamadı.");
    return { message: "Kritik sınır güncellendi." };
  });
}
