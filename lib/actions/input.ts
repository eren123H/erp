import "server-only";
import { parseMoney } from "../format";
import { InputError } from "./run";

/** Görünmeyen karakterleri atar: sıfır genişlikli boşluk, sıfır baytı, yazı yönü işaretleri, dolgu harfleri.
 * Sekme ve satır sonu boşluğa döner; Excel'den yapıştırılan iki kelime birleşmesin.
 * İki parça yazılan harf (s + kuyruk, i + nokta) tek harf olur; ekranda aynı görünen iki kayıt açılmasın.
 * Excel'de sayıyı metin yapan tek tırnak ('8690…) da değerin parçası değildir. */
export const visible = (value: FormDataEntryValue | null) =>
  String(value ?? "")
    .normalize("NFC")
    .replace(/i\u0307/g, "i")
    .replace(/\s+/g, " ")
    .replace(/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/gu, "")
    .replace(/ +/g, " ") // aradaki görünmez karakter silinince iki boşluk yan yana kalabilir
    .trim()
    .replace(/^'(?=\d+$)/, "");

/**
 * Yazılış farkını siler: "SİYAH", "SIYAH" ve "siyah" aynıdır; "42.5" ile "42,5" ve virgülden sonraki boşluk da.
 * Veritabanındaki same_key ile aynı kuraldır, tekillik orada sağlanır; biri değişirse öteki de değişir.
 */
export const sameKey = (value: string) =>
  visible(value)
    .toLocaleLowerCase("tr")
    .replaceAll("ı", "i")
    .replace(/([0-9])\.(?=[0-9])/g, "$1,")
    .replace(/([,;]) +/g, "$1");

export const text = (form: FormData, name: string, label: string, max = 80) => toText(form.get(name), label, max);

export function toText(raw: FormDataEntryValue | null, label: string, max: number, min = 0): string {
  const value = visible(raw);
  if (!value) throw new InputError(`${label} boş olamaz.`);
  if (value.length > max) throw new InputError(`${label} en fazla ${max} karakter olabilir.`);
  if (value.length < min) throw new InputError(`${label} en az ${min} karakter olmalı.`);
  return value;
}

/** Excel'in hücreye yazdığı hata: ######## · #YOK · #AD? · #BAŞV! */
export const isExcelError = (value: string) => /^#+$|^#(YOK|N\/A)$|^#\S*[!?]$/i.test(value);
/** Excel'in sayıya çevirdiği kod: 8,69E+12 · 8690000000011,00. "305.000" sayı değil, mağazanın kodudur (model, renk). */
const numberedCode = /^\d+E\+\d+$|^\d+[.,]\d+E\+?\d+$|^\d+([.,]00|,00+)$|^\d{8,}[.,]0+$/i;

/** Arasına binlik noktası konmuş kodun rakamları: "8.690.000.000.011" → "8690000000011". Öyle değilse boş. */
const groupedDigits = (code: string) =>
  /^\d{1,3}([.,]\d{3})+([.,]0{1,2})?$/.test(code) ? code.replace(/[.,]0{1,2}$/, "").replace(/\D/g, "") : "";

/**
 * "40.170.725" Excel'in nokta koyduğu kısa barkod (8 haneli EAN, baştaki sıfırı düşmüş UPC) olabilir, mağazanın
 * kendi kodu da. Barkodun son hanesi öncekilerden hesaplanır; tutuyorsa noktasız hali döner, kullanıcı uyarılır.
 */
export function dottedBarcode(code: string): string | null {
  const digits = groupedDigits(code);
  const sum = [...digits].reverse().reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1), 0);
  return /^(\d{8}|\d{11})$/.test(digits) && sum % 10 === 0 ? digits : null;
}

/** Dosyadan gelen barkod ve stok kodu. Bozuksa ne yapılacağını söyler, değilse aynen döndürür. */
function unbroken(code: string, label: string, isBroken: boolean): string {
  if (isBroken || numberedCode.test(code) || isExcelError(code)) {
    throw new InputError(`${label} bozulmuş (${code}). Excel'de sütunu Metin biçimine çevirip yeniden yazın.`);
  }
  return code;
}

/** Stok kodu noktalı olabilir: 101.002.042 (model, renk, beden). Yalnızca 13 haneli barkoda benzeyeni bozuk sayılır. */
export const unbrokenSku = (code: string) => unbroken(code, "Stok kodu", groupedDigits(code).length >= 13);

/** Barkod: 3-40 karakter, boşluksuz. Okuyucudan ya da panelden kopyalanırken araya giren boşluk silinir. */
export function toBarcode(raw: FormDataEntryValue | null): string {
  const code = visible(raw).replace(/\s/g, "");
  const value = unbroken(code, "Barkod", groupedDigits(code).length >= 12);
  if (value.length < 3 || value.length > 40) throw new InputError("Barkod 3 ile 40 karakter arasında olmalı.");
  return value;
}

export function optionalText(form: FormData, name: string, label: string, max = 200): string | null {
  return visible(form.get(name)) ? text(form, name, label, max) : null;
}

export function integer(form: FormData, name: string, label: string, min = 0, max = 100_000): number {
  return toInteger(form.get(name), label, min, max);
}

export function toInteger(value: FormDataEntryValue | null, label: string, min: number, max: number): number {
  const raw = String(value ?? "").trim();
  const number = /^\d{1,9}$/.test(raw) ? Number(raw) : NaN;
  if (!(number >= min && number <= max)) {
    throw new InputError(`${label} ${min} ile ${max.toLocaleString("tr-TR")} arasında bir tam sayı olmalı.`);
  }
  return number;
}

/**
 * Dosyadaki adet. Excel, "Sayı" biçimindeki hücreyi "5,00" ya da "1.200" diye yazar. "5.000" ise Excel'de
 * beş bin, küsuratı noktayla yazan programda beştir; tahmin edilmez.
 */
export function toFileInteger(value: string, label: string, min: number, max: number): number {
  const unclear = /^([1-9]\d{0,2})\.000$/.exec(value);
  if (unclear) throw new InputError(`${label} (${value}) ${unclear[1]} mi, ${unclear[1]}000 mi belli değil. Noktasız yazın.`);
  const plain = /^[1-9]\d{0,2}(\.\d{3})+(,0+)?$/.test(value)
    ? value.replace(/,0+$/, "").replaceAll(".", "")
    : value.replace(/^(\d+)[.,]0{1,2}$/, "$1");
  return toInteger(plain, label, min, max);
}

export const id = (form: FormData, name = "id") => integer(form, name, "Kayıt numarası", 1, 999_999_999);

/** Tutarı metin olarak döner; hesap veritabanında yapılır. */
export function amount(form: FormData, name: string, label: string): string {
  return toAmount(form.get(name), label);
}

function toAmount(value: FormDataEntryValue | null, label: string): string {
  const parsed = parseMoney(String(value ?? ""));
  if (parsed === null) throw new InputError(`${label} geçerli bir tutar olmalı. Örnek: 1.250,50`);
  return parsed;
}

/** Boş bırakılabilen alan: boşsa null, doluysa kendi kuralıyla okunur. */
export const optional = <T>(form: FormData, name: string, read: () => T): T | null =>
  String(form.get(name) ?? "").trim() === "" ? null : read();

/** Yüzde: 0 ile 100 arası. "18" ve "21,5" yazılabilir. */
export const rate = (form: FormData, name: string, label: string) => toRate(form.get(name), label);

export function toRate(value: FormDataEntryValue | null, label: string): string {
  const parsed = toAmount(value, label);
  if (!/^\d+(\.\d+)?$/.test(parsed) || Number(parsed) > 100) throw new InputError(`${label} 0 ile 100 arasında olmalı.`);
  return parsed;
}

/** KDV oranı: 0 ya da 1-100. Excel yüzde 10'u 0,1 diye tutar; öyle gelirse binde bir KDV yazılmasın. */
export function toVatRate(value: FormDataEntryValue | null, label = "KDV oranı"): string {
  const parsed = toRate(value, label);
  if (/^0+\.\d*[1-9]/.test(parsed)) {
    throw new InputError(`${label} ${parsed.replace(".", ",")} okundu. Yüzde 10 için 10 yazın.`);
  }
  return parsed;
}

/** Kargo bedeli gibi sıfır olabilen tutar. */
export function fee(form: FormData, name: string, label: string): string {
  const parsed = toAmount(form.get(name), label);
  if (!/^\d{1,6}(\.\d+)?$/.test(parsed)) throw new InputError(`${label} 0 ile 999.999,99 TL arasında olmalı.`);
  return parsed;
}

/** Fiyat ve birim maliyet. Sınır tablodakiyle aynıdır: sıfırdan büyük, bir milyondan az. */
export function price(form: FormData, name: string, label: string): string {
  return toPrice(form.get(name), label);
}

export function toPrice(value: FormDataEntryValue | null, label: string): string {
  const parsed = toAmount(value, label);
  if (!/^\d{1,6}(\.\d+)?$/.test(parsed) || !/[1-9]/.test(parsed)) {
    throw new InputError(`${label} 0,01 ile 999.999,99 TL arasında olmalı.`);
  }
  return parsed;
}

export function oneOf<T extends string>(form: FormData, name: string, label: string, options: readonly T[]): T {
  const value = String(form.get(name) ?? "");
  if (!options.includes(value as T)) throw new InputError(`${label} seçin.`);
  return value as T;
}

/** Aynı adlı alanlardan ürün satırları kurar. Satın almada birim maliyet zorunlu, satışta fiyat isteğe bağlıdır. */
export function lines(form: FormData, withCost: boolean) {
  const quantities = form.getAll("quantity");
  const costs = form.getAll("unit_cost");
  const prices = form.getAll("unit_price");
  const rows = form.getAll("variant_id").flatMap((variant, index) =>
    variant === ""
      ? []
      : [
          {
            variant_id: toInteger(variant, "Ürün", 1, 999_999_999),
            quantity: toInteger(quantities[index] ?? null, "Adet", 1, withCost ? 10_000 : 1_000),
            ...(withCost && { unit_cost: toPrice(costs[index] ?? null, "Birim maliyet") }),
            ...(!withCost && String(prices[index] ?? "").trim() !== "" && { unit_price: toPrice(prices[index], "Satış fiyatı") }),
          },
        ],
  );
  if (rows.length === 0) throw new InputError("En az bir ürün seçin.");
  if (rows.length > 50) throw new InputError("Bir siparişte en fazla 50 satır olabilir.");
  return rows;
}

/** "received-12" gibi satır numarası taşıyan alanları toplar. Boş ve 0 atlanır. */
export function numberedFields(form: FormData, prefix: string, label: string) {
  return [...form.entries()].flatMap(([key, value]) => {
    const match = new RegExp(`^${prefix}-(\\d{1,9})$`).exec(key);
    if (!match || value === "") return [];
    const quantity = toInteger(value, label, 0, 10_000);
    return quantity === 0 ? [] : [{ line_id: Number(match[1]), quantity }];
  });
}
