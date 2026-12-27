// Neon'a bağlanmadan geliştirme: yerel veritabanını açar, şemayı ve demo
// verisini hazırlar, sonra Next.js'i bu veritabanıyla başlatır.
// --empty: demo yerine boş ve demo olmayan ayrı bir veritabanı (erp_empty). Kendi verisiyle
// başlayan bir satıcının göreceği hali denemek içindir; demo verisine dokunmaz.
import { spawn } from "node:child_process";
import path from "node:path";
import pg from "pg";
import { startLocalDb } from "./local-db.mjs";
import { migrate, resetDemo } from "./migrate.mjs";

const { server, url } = await startLocalDb({
  dir: path.resolve(".pgdata"),
  port: 54329,
  persistent: true,
});

const admin = new pg.Client({ connectionString: url("postgres") });
await admin.connect();
const isEmpty = process.argv.includes("--empty");
const database = isEmpty ? "erp_empty" : "erp_dev";
const { rowCount } = await admin.query("select 1 from pg_database where datname = $1", [database]);
if (!rowCount) await admin.query(`create database ${database}`);
await admin.end();

const databaseUrl = url(database);
await migrate(databaseUrl);
if (!isEmpty && (!rowCount || process.argv.includes("--demo"))) await resetDemo(databaseUrl);

const command = process.argv.includes("--start") ? "start" : "dev";
// Boş kurulumda rol şifresiz seçilir ve içinde kullanıcının kendi verisi olur: yalnızca bu bilgisayar açabilsin.
const host = isEmpty ? ["-H", "127.0.0.1"] : [];
const next = spawn(process.execPath, ["node_modules/next/dist/bin/next", command, "-p", process.env.PORT ?? "3000", ...host], {
  stdio: "inherit",
  env: { ...process.env, DATABASE_URL: databaseUrl, LOCAL_ROLE_LOGIN: isEmpty ? "1" : "" },
});

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  next.kill();
  await server.stop();
  process.exit(0);
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
next.on("exit", stop);
