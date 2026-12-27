import "server-only";
import { cache } from "react";
import { call } from "./db";

/** Veritabanı herkese açık demo mu? Aynı sayfa içinde bir kez sorulur. */
export const isDemo = cache(() => call<boolean>("is_demo", []));

/**
 * Şifresiz rol seçimi yalnızca demoda vardır. İkinci koşul boş veritabanını bu bilgisayarda
 * denemek içindir (npm run dev:local -- --empty); yayınlanan sitede hiç geçerli olmaz.
 */
export const canPickRole = async () =>
  (process.env.NODE_ENV === "development" && process.env.LOCAL_ROLE_LOGIN === "1") || (await isDemo());
