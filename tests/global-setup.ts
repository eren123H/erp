import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";
import type { TestProject } from "vitest/node";
import { startLocalDb } from "../scripts/local-db.mjs";
import { migrate } from "../scripts/migrate.mjs";

declare module "vitest" {
  export interface ProvidedContext {
    serverUrl: string;
  }
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

// Testler gerçek bir PostgreSQL üzerinde çalışır. Şema bir kez "template_erp"
// veritabanına kurulur; her test dosyası bunun kendi kopyasını alır.
export default async function setup(project: TestProject) {
  const dir = await mkdtemp(path.join(tmpdir(), "erp-test-"));
  const { server, url } = await startLocalDb({
    dir: path.join(dir, "data"),
    port: await freePort(),
    persistent: false,
  });
  const admin = new pg.Client({ connectionString: url("postgres") });
  await admin.connect();
  await admin.query("create database template_erp");
  await admin.end();
  const stop = async () => {
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  };
  try {
    await migrate(url("template_erp"));
  } catch (error) {
    await stop();
    throw error;
  }
  project.provide("serverUrl", url(""));
  return stop;
}
