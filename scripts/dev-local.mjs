// Neon'a bağlanmadan geliştirme: yerel veritabanını açar, şemayı ve demo
// verisini hazırlar, sonra Next.js'i bu veritabanıyla başlatır.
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
const { rowCount } = await admin.query(
  "select 1 from pg_database where datname = 'erp_dev'",
);
if (!rowCount) await admin.query("create database erp_dev");
await admin.end();

const databaseUrl = url("erp_dev");
await migrate(databaseUrl);
if (!rowCount || process.argv.includes("--demo")) await resetDemo(databaseUrl);

const command = process.argv.includes("--start") ? "start" : "dev";
const next = spawn(process.execPath, ["node_modules/next/dist/bin/next", command, "-p", process.env.PORT ?? "3000"], {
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
