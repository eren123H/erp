import "server-only";
import { parseMoney } from "../format";
import { InputError } from "./run";

/** Görünmeyen karakterleri atar: sıfır genişlikli boşluk, sıfır baytı, yazı yönü işaretleri, dolgu harfleri.
 * Sekme ve satır sonu boşluğa döner; Excel'den yapıştırılan iki kelime birleşmesin. */
const visible = (value: FormDataEntryValue | null) => String(value ?? "").replace(/\s+/g, " ").replace(/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/gu, "").trim();

export function text(form: FormData, name: string, label: string, max = 80): string {
  const value = visible(form.get(name));
  if (!value) throw new InputError(`${label} boş olamaz.`);
  if (value.length > max) throw new InputError(`${label} en fazla ${max} karakter olabilir.`);
  return value;
}

export function optionalText(form: FormData, name: string, label: string, max = 200): string | null {
  return visible(form.get(name)) ? text(form, name, label, max) : null;
}

export function integer(form: FormData, name: string, label: string, min = 0, max = 100_000): number {
  return toInteger(form.get(name), label, min, max);
}

function toInteger(value: FormDataEntryValue | null, label: string, min: number, max: number): number {
  const raw = String(value ?? "").trim();
  const number = /^\d{1,9}$/.test(raw) ? Number(raw) : NaN;
  if (!(number >= min && number <= max)) {
    throw new InputError(`${label} ${min} ile ${max.toLocaleString("tr-TR")} arasında bir tam sayı olmalı.`);
  }
  return number;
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

/** Fiyat ve birim maliyet. Sınır tablodakiyle aynıdır: sıfırdan büyük, bir milyondan az. */
export function price(form: FormData, name: string, label: string): string {
  return toPrice(form.get(name), label);
}

function toPrice(value: FormDataEntryValue | null, label: string): string {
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

/** Aynı adlı alanlardan ürün satırları kurar (variant_id, quantity, unit_cost). */
export function lines(form: FormData, withCost: boolean) {
  const quantities = form.getAll("quantity");
  const costs = form.getAll("unit_cost");
  const rows = form.getAll("variant_id").flatMap((variant, index) =>
    variant === ""
      ? []
      : [
          {
            variant_id: toInteger(variant, "Ürün", 1, 999_999_999),
            quantity: toInteger(quantities[index] ?? null, "Adet", 1, withCost ? 10_000 : 1_000),
            ...(withCost && { unit_cost: toPrice(costs[index] ?? null, "Birim maliyet") }),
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
