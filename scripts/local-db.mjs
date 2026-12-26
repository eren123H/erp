// Gerçek bir PostgreSQL'i proje klasörünün içinden çalıştırır.
// Bilgisayara ayrıca PostgreSQL kurmak gerekmez.
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import path from "node:path";

export async function startLocalDb({ dir, port, persistent }) {
  const server = new EmbeddedPostgres({
    databaseDir: dir,
    port,
    user: "erp",
    password: "erp",
    persistent,
    autoRehydrateSymlinks: true,
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    onLog: () => {},
    onError: () => {},
  });
  if (!existsSync(path.join(dir, "PG_VERSION"))) await server.initialise();
  await server.start();
  return {
    server,
    url: (name) => `postgres://erp:erp@127.0.0.1:${port}/${name}`,
  };
}
