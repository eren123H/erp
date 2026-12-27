// Neon'a bağlanmadan geliştirme: yerel veritabanını açar, şemayı ve demo
// verisini hazırlar, sonra Next.js'i bu veritabanıyla başlatır.
// --empty: demo yerine boş ve demo olmayan ayrı bir veritabanı (erp_empty). Kendi verisiyle
// başlayan bir satıcının göreceği hali denemek içindir; demo verisine dokunmaz.
import { spawn } from "node:child_process";
import path from "node:path";
import pg from "pg";
import { localPort, startLocalDb } from "./local-db.mjs";
import { migrate, resetDemo } from "./migrate.mjs";

const { server, url } = await startLocalDb({
  dir: path.resolve(".pgdata"),
  port: localPort,
  persistent: true,
}).catch((error) => {
  // Paket çoğu zaman nedenini söylemez, hata boş gelir.
  console.error(`PostgreSQL açılamadı. Program başka bir terminalde açıksa önce onu kapatın (port ${localPort}).`, error?.message ?? "");
  process.exit(1);
});

const admin = new pg.Client({ connectionString: url("postgres") });
await admin.connect();
const isEmpty = process.argv.includes("--empty");
const database = isEmpty ? "erp_empty" : "erp_dev";
const { rowCount } = await admin.query("select 1 from pg_database where datname = $1", [database]);
if (!rowCount) await admin.query(`create database ${database}`);
await admin.end();

const databaseUrl = url(database);
try {
  await migrate(databaseUrl);
  if (!isEmpty && (!rowCount || process.argv.includes("--demo"))) await resetDemo(databaseUrl);
} catch (error) {
  // PostgreSQL de kapatılır; arkada açık kalırsa sonraki açılış hata verir.
  console.error(error.message);
  await server.stop();
  process.exit(1);
}

if (isEmpty) console.log("Şifreyle girilir. İlk yöneticiyi açmak için başka bir terminalde: npm run user:admin -- --empty");

const command = process.argv.includes("--start") ? "start" : "dev";
// Boş kurulumda kişinin kendi verisi olur ve şifre şifrelenmeden (http) gider: yalnızca bu bilgisayar açabilsin.
const host = isEmpty ? ["-H", "127.0.0.1"] : [];
const next = spawn(process.execPath, ["node_modules/next/dist/bin/next", command, "-p", process.env.PORT ?? "3000", ...host], {
  stdio: "inherit",
  env: { ...process.env, DATABASE_URL: databaseUrl },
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
