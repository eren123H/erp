"use server";

import { query } from "../db";
import { fee, id, oneOf, rate, text, toVatRate } from "./input";
import { InputError, run, type ActionResult } from "./run";

type Previous = ActionResult | null;

/** Kanal formundaki alanlar, channels tablosundaki sırayla. */
function channel(form: FormData) {
  const isMarketplace = oneOf(form, "kind", "Kanal türü", ["marketplace", "own"]) === "marketplace";
  const withholding = rate(form, "withholding_rate", "Stopaj oranı");
  if (!isMarketplace && Number(withholding) !== 0) {
    throw new InputError("Kendi sitenizde stopaj 0 olmalı. Stopajı yalnızca pazaryeri keser.");
  }
  return [
    text(form, "name", "Kanal adı", 40),
    isMarketplace,
    rate(form, "commission_rate", "Komisyon oranı"),
    withholding,
    fee(form, "shipping_fee", "Kargo bedeli"),
    toVatRate(form.get("service_vat_rate"), "Hizmet KDV oranı"),
  ];
}

export async function createChannel(_: Previous, form: FormData) {
  return run("settings.edit", async () => {
    await query(
      `insert into channels (name, is_marketplace, commission_rate, withholding_rate, shipping_fee, service_vat_rate)
       values ($1, $2, $3, $4, $5, $6)`,
      channel(form),
    );
    return { message: "Kanal eklendi." };
  });
}

export async function updateChannel(_: Previous, form: FormData) {
  return run("settings.edit", async () => {
    const updated = await query(
      `update channels set name = $2, is_marketplace = $3, commission_rate = $4, withholding_rate = $5,
              shipping_fee = $6, service_vat_rate = $7
        where id = $1 returning id`,
      [id(form), ...channel(form)],
    );
    if (updated.length === 0) throw new InputError("Kanal bulunamadı.");
    return { message: "Kanal güncellendi. Eski siparişler eski oranlarla kalır." };
  });
}

export async function createSupplier(_: Previous, form: FormData) {
  return run("settings.edit", async () => {
    await query("insert into suppliers (name) values ($1)", [text(form, "name", "Tedarikçi adı", 60)]);
    return { message: "Tedarikçi eklendi." };
  });
}

export async function updateSupplier(_: Previous, form: FormData) {
  return run("settings.edit", async () => {
    const updated = await query("update suppliers set name = $2 where id = $1 returning id", [
      id(form), text(form, "name", "Tedarikçi adı", 60),
    ]);
    if (updated.length === 0) throw new InputError("Tedarikçi bulunamadı.");
    return { message: "Tedarikçi güncellendi." };
  });
}
