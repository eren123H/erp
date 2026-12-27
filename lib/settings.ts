import "server-only";
import { cache } from "react";
import { call } from "./db";

/** Veritabanı herkese açık demo mu? Aynı sayfa içinde bir kez sorulur. */
export const isDemo = cache(() => call<boolean>("is_demo", []));
