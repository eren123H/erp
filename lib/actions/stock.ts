"use server";

import { call, query, queryOne } from "../db";
import { amount, id, integer, optionalText, price, text } from "./input";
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
  return run("stock.adjust", async (role) => {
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

function vatRate(form: FormData): string {
  const value = amount(form, "vat_rate", "KDV oranı");
  if (value.startsWith("-") || Number(value) > 100) throw new InputError("KDV oranı 0 ile 100 arasında olmalı.");
  return value;
}

export async function createProduct(_: Previous, form: FormData) {
  return run("products.edit", async () => {
    const list = (name: string, label: string) => {
      const items = text(form, name, label, 200).split(",").map((item) => item.trim()).filter(Boolean);
      const unique = [...new Set(items)];
      if (unique.length === 0) throw new InputError(`${label} boş olamaz.`);
      if (unique.length > 15) throw new InputError(`${label} en fazla 15 tane olabilir.`);
      return unique;
    };
    const values = [
      text(form, "name", "Ürün adı"),
      text(form, "category", "Kategori", 40),
      price(form, "price", "Satış fiyatı"),
      vatRate(form),
    ];
    const colors = list("colors", "Renkler");
    const sizes = list("sizes", "Bedenler");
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
    const updated = await query(
      "update products set name = $2, category = $3, price = $4, vat_rate = $5 where id = $1 returning id",
      [id(form), text(form, "name", "Ürün adı"), text(form, "category", "Kategori", 40), price(form, "price", "Satış fiyatı"), vatRate(form)],
    );
    if (updated.length === 0) throw new InputError("Ürün bulunamadı.");
    return { message: "Ürün güncellendi. Eski siparişler eski fiyat ve KDV ile kalır." };
  });
}

export async function addVariant(_: Previous, form: FormData) {
  return run("products.edit", async () => {
    const productId = id(form, "product_id");
    const row = await queryOne<{ id: number }>(
      "insert into product_variants (product_id, color, size, reorder_level) values ($1, $2, $3, $4) returning id",
      [productId, text(form, "color", "Renk", 30), text(form, "size", "Beden", 15), integer(form, "reorder_level", "Kritik sınır", 0, 10_000)],
    );
    return { message: "Varyant eklendi.", href: `/products/${productId}?variant=${row!.id}` };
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
