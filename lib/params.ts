import { notFound } from "next/navigation";

export type SearchParams = Record<string, string | string[] | undefined>;

/** Adres çubuğundaki değer. Aynı ad iki kez yazılmışsa ilki alınır; PostgreSQL'in kabul etmediği sıfır baytı atılır. */
export function param(params: SearchParams, name: string): string {
  const value = params[name];
  return ((Array.isArray(value) ? value[0] : value) ?? "").replaceAll("\0", "");
}

/** Adresten gelen kayıt numarası; sayı değilse 404. */
export function recordId(value: string): number {
  if (!/^\d{1,9}$/.test(value)) notFound();
  return Number(value);
}

export function pageNumber(params: SearchParams): number {
  const value = param(params, "page");
  return /^[1-9]\d{0,5}$/.test(value) ? Number(value) : 1;
}

export const pageSize = 25;

/** Kayıt sayısına göre son sayfanın numarası. Boş liste de bir sayfadır. */
export const lastPage = (total: number) => Math.max(1, Math.ceil(total / pageSize));

/** Sayfalanmayan listelerde gösterilen en yeni kayıt sayısı. */
export const listLimit = 100;
