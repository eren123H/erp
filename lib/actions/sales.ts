"use server";

import { call, queryOne } from "../db";
import type { ReturnReason } from "../labels";
import { can } from "../permissions";
import { fee, id, integer, lines, numberedFields, oneOf, optional, rate, text } from "./input";
import { InputError, run, type ActionResult } from "./run";

type Previous = ActionResult | null;

const reasons: readonly ReturnReason[] = ["size", "defect", "changed_mind", "wrong_item", "other"];

/** Yalnızca demoda sorulur; gerçek kurulumda formda gönderilse bile okunmaz. */
const customer = (form: FormData) => [
  text(form, "customer_name", "Müşteri adı", 60),
  text(form, "customer_city", "Şehir", 40),
];

export async function createSampleOrder() {
  return run("orders.edit", async () => {
    const orderId = await call<number>("create_sample_order", []);
    return { message: `Pazaryerinden sipariş ${orderId} geldi.`, href: `/orders/${orderId}` };
  });
}

export async function createOrder(_: Previous, form: FormData) {
  return run("orders.edit", async (role, viewer) => {
    // Boş bırakılan fiyat ve kesinti gönderilmez; veritabanı üründeki ve kanaldakini kullanır.
    const commission = optional(form, "commission_rate", () => rate(form, "commission_rate", "Komisyon oranı"));
    const shipping = optional(form, "shipping_fee", () => fee(form, "shipping_fee", "Kargo bedeli"));
    if ((commission !== null || shipping !== null) && !can(viewer, "settings.edit")) {
      throw new InputError("Kesintiyi yalnızca yönetici değiştirebilir.");
    }
    const items = lines(form, false).map((line) => (commission === null ? line : { ...line, commission_rate: commission }));
    const row = await queryOne<{ id: number }>(
      "select create_sales_order($1, case when $2::text is not null then customer_id_for($2, $3) end, $4, $5, now(), $6) as id",
      [id(form, "channel_id"), ...(viewer.isDemo ? customer(form) : [null, null]), JSON.stringify(items), role, shipping],
    );
    return { message: `Sipariş ${row!.id} kaydedildi.`, href: `/orders/${row!.id}` };
  });
}

export async function approveOrder(_: Previous, form: FormData) {
  return run("orders.edit", async () => {
    await call("approve_sales_order", [id(form)]);
    return { message: "Sipariş onaylandı, ürünler ayrıldı." };
  });
}

export async function shipOrder(_: Previous, form: FormData) {
  return run("orders.ship", async (role) => {
    await call("ship_sales_order", [id(form), role]);
    return { message: "Sipariş kargolandı. Değişenler aşağıda." };
  });
}

export async function completeOrder(_: Previous, form: FormData) {
  return run("orders.edit", async () => {
    await call("complete_sales_order", [id(form)]);
    return { message: "Sipariş teslim edildi olarak kapandı." };
  });
}

export async function cancelOrder(_: Previous, form: FormData) {
  return run("orders.edit", async () => {
    await call("cancel_sales_order", [id(form)]);
    return { message: "Sipariş iptal edildi, ayrılan ürünler serbest." };
  });
}

export async function registerReturn(_: Previous, form: FormData) {
  return run("returns.create", async (role) => {
    const returned = [
      ...numberedFields(form, "good", "İade adedi").map((line) => ({ ...line, is_damaged: false })),
      ...numberedFields(form, "damaged", "Hasarlı adet").map((line) => ({ ...line, is_damaged: true })),
    ];
    if (returned.length === 0) throw new InputError("İade adedini en az bir ürün için girin.");
    await call("register_return", [id(form), oneOf(form, "reason", "İade nedeni", reasons), JSON.stringify(returned), role]);
    return { message: "İade alındı." };
  });
}

export async function addWaitlistEntry(_: Previous, form: FormData) {
  return run("waitlist.edit", async () => {
    await queryOne("select add_waitlist_entry($1, customer_id_for($2, $3), $4)", [
      id(form, "variant_id"),
      ...customer(form),
      integer(form, "quantity", "Adet", 1, 100),
    ]);
    return { message: "Müşteri bekleyenlere eklendi." };
  });
}

export async function notifyWaitlistEntry(_: Previous, form: FormData) {
  return run("waitlist.edit", async () => {
    await call("notify_waitlist_entry", [id(form)]);
    return { message: "Haber verildi olarak işaretlendi." };
  });
}

export async function convertWaitlistEntry(_: Previous, form: FormData) {
  return run("waitlist.edit", async (role) => {
    const orderId = await call<number>("convert_waitlist_entry", [id(form), role]);
    return { message: `Sipariş ${orderId} açıldı, ürün bu müşteriye ayrıldı.`, href: `/orders/${orderId}` };
  });
}

export async function cancelWaitlistEntry(_: Previous, form: FormData) {
  return run("waitlist.edit", async () => {
    await call("cancel_waitlist_entry", [id(form)]);
    return { message: "Müşteri listeden çıkarıldı." };
  });
}
