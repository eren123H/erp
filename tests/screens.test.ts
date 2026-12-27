import path from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server.edge";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { money } from "@/lib/format";
import type { Role } from "@/lib/permissions";
import { resetDemo } from "../scripts/migrate.mjs";
import { testDb } from "./helpers";
import { jar, newUser, signInAs } from "./session-helpers";

// Ekranlar gerçekten çizilir ve yazıya bakılır: göremeyeceği bilgi kişinin tarayıcısına hiç gitmemelidir.
vi.mock("next/headers", () => ({ cookies: async () => jar }));
vi.mock("next/cache", () => ({ refresh: () => {} }));
class Redirect extends Error {}
vi.mock("next/navigation", async (original) => ({
  ...(await original<object>()),
  redirect: (to: string) => { throw new Redirect(to); },
  notFound: () => { throw new Error("404"); },
  usePathname: () => "/dashboard",
  useRouter: () => ({ push() {}, refresh() {}, prefetch() {} }),
}));

const db = testDb();
beforeAll(async () => {
  // Bütün ekranları dolu görmek için demo verisi; sonra veritabanı gerçek kurulum sayılır.
  await resetDemo(db.pool.options.connectionString);
  await db.pool.query(`begin; set local session_replication_role = replica; update app_settings set is_demo = false; commit;`);
  process.env.DATABASE_URL = db.pool.options.connectionString;
});
afterAll(() => (globalThis as unknown as { pool?: Pool }).pool?.end());

type Screen = (props: object) => Promise<ReactNode>;

/** Sayfayı çizer. Kişi başka yere yollanırsa adresi döner. */
async function show(file: string, id = "1", search: Record<string, string> = {}): Promise<string> {
  const screen = (await import(path.resolve("app", file, "page.tsx")) as { default: Screen }).default;
  try {
    const tree = await screen({ params: Promise.resolve({ id, slug: id }), searchParams: Promise.resolve(search) });
    let failure: unknown;
    const stream = await renderToReadableStream(createElement("main", null, tree), { onError: (error) => void (failure = error) });
    const html = await new Response(stream).text();
    if (failure) throw failure;
    // "Kâr raporlarını Yönetici ve Muhasebe rolleri görür" notu rakam değildir, aramaya girmesin.
    return html.replace(/<!-- -->/g, "").replace(/<p[^>]*>[^<]*Yönetici ve Muhasebe roller[^<]*<\/p>/g, "");
  } catch (error) {
    if (error instanceof Redirect) return `yönlendi: ${error.message}`;
    throw error;
  }
}

const reports = ["stock-value", "variant-sales", "returns", "channel-profit"];

/** Kişinin açabildiği bütün ekranların yazısı, ekran adıyla. */
async function everything(...held: Role[]): Promise<Record<string, string>> {
  await signInAs(db, await newUser(db, held));
  const order = async (status: string) => String(await db.value("select max(id) from sales_orders where status = $1", [status]));
  const pages: [string, string?][] = [
    ["(app)/dashboard"], ["(app)/orders"], ["(app)/orders/new"], ["(app)/products"], ["(app)/purchasing"], ["(app)/purchasing/new"],
    ["(app)/waitlist"], ["(app)/reports"], ["(app)/accounting"], ["(app)/accounting/payouts"], ["(app)/accounting/trial-balance"],
    ["(app)/settings"], ["(app)/settings/users"], ["(app)/settings/suppliers"],
    ["(app)/purchasing/[id]", String(await db.value("select max(id) from purchase_orders"))], ["(app)/products/[id]", "1"], ["(app)/accounting/entries/[id]", "1"],
    ...(await Promise.all(["new", "approved", "shipped", "completed", "returned", "cancelled"].map(order))).map((id): [string, string] => ["(app)/orders/[id]", id]),
    ...reports.map((slug): [string, string] => ["(app)/reports/[slug]", slug]),
  ];
  const result: Record<string, string> = {};
  for (const [file, id] of pages) result[`${file} ${id ?? ""}`.trim()] = await show(file, id);
  return result;
}
const opened = (pages: Record<string, string>) => Object.entries(pages).filter(([, html]) => !html.startsWith("yönlendi"));
const having = (pages: Record<string, string>, words: RegExp) => opened(pages).filter(([, html]) => words.test(html)).map(([name]) => name);

const cost = /maliyet|kâr|zarar|hakediş|mizan|yevmiye|komisyon tutarı|alacak/i;
const incoming = /yolda|satın alma \d|tedarikçiden/i;
const customer = /bekleyen (müşteri|kişi)|müşteri|haber ver/i;

/** Ürünlerin ortalama maliyetleri, ekranda yazıldığı gibi. Satış fiyatıyla aynı olan rakam ayırt edilemez, sayılmaz. */
async function costFigures() {
  const rows = await db.rows<{ value: string }>(
    `select distinct average_cost as value from variant_stock where average_cost is not null
     union select distinct profit from sales_order_profit where profit <> 0`);
  const prices = new Set((await db.rows<{ price: string }>("select price from products")).map((row) => money(row.price)));
  return rows.map((row) => money(row.value)).filter((figure) => figure.length > 5 && !prices.has(figure));
}
const figuresIn = (pages: Record<string, string>, figures: string[]) =>
  opened(pages).flatMap(([name, html]) => figures.filter((figure) => html.includes(`>${figure}<`) || html.includes(`${figure} TL`)).map((figure) => `${name}: ${figure}`));

test("şifre sorulan formlar, JavaScript yüklenmeden gönderilse de şifreyi adrese yazmaz", async () => {
  const user = await newUser(db, ["sales"]); // hiç kullanıcı yokken giriş formu da yoktur
  jar.values.clear();
  const pages = [await show("")];
  await signInAs(db, user);
  pages.push(await show("password"));
  for (const html of pages) {
    const forms = (html.match(/<form[\s\S]*?<\/form>/g) ?? []).filter((form) => form.includes('type="password"'));
    expect(forms).toHaveLength(1);
    expect(forms[0]).toMatch(/^<form[^>]* method="post"/);
  }
});

describe("gerçek kurulumda", () => {
  test("yönetici ve muhasebe her şeyi görür (arama gerçekten bir şey buluyor)", async () => {
    const pages = await everything("admin", "accounting");
    expect(Object.entries(pages).filter(([, html]) => html.startsWith("yönlendi"))).toEqual([["(app)/waitlist", "yönlendi: /no-access"]]);
    expect(having(pages, cost).length).toBeGreaterThan(8);
    expect(having(pages, incoming).length).toBeGreaterThan(2);
    expect(figuresIn(pages, await costFigures()).length).toBeGreaterThan(5);
  });
  test("satış ve depo bir aradayken de maliyet ve kâr hiçbir ekranda yok, yoldaki mal var", async () => {
    const pages = await everything("sales", "warehouse");
    expect(opened(pages).length).toBeGreaterThan(12);
    expect(having(pages, cost)).toEqual([]);
    expect(figuresIn(pages, await costFigures())).toEqual([]);
    expect(having(pages, incoming)).toContain("(app)/dashboard");
  });
  test("yalnızca satış yoldaki malı ve satın alma numarasını görmez", async () => {
    const pages = await everything("sales");
    expect(having(pages, cost)).toEqual([]);
    expect(figuresIn(pages, await costFigures())).toEqual([]);
    expect(having(pages, incoming)).toEqual([]);
  });
  test("müşteri adı ve bekleyen listesi hiçbir ekranda geçmez", async () => {
    const names = await db.rows<{ name: string }>("select name from customers");
    expect(names.length).toBeGreaterThan(3);
    await db.pool.query("begin; set local session_replication_role = replica; update sales_orders set customer_id = null; commit;");
    const pages = await everything("admin", "sales", "warehouse", "accounting");
    for (const { name } of names) expect(having(pages, new RegExp(name.replace(".", "\\."))), name).toEqual([]);
    expect(having(pages, customer)).toEqual([]);
  });
});
