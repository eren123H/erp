// Gerçek bir PostgreSQL'i proje klasörünün içinden çalıştırır.
// Bilgisayara ayrıca PostgreSQL kurmak gerekmez.
import { existsSync } from "node:fs";
import path from "node:path";

/** npm run dev:local'in açtığı PostgreSQL ve içindeki boş kurulum. Yalnızca bu bilgisayardan erişilir. */
export const localPort = 54329;
const localUrl = (port, name) => `postgres://erp:erp@127.0.0.1:${port}/${name}`;
export const emptyUrl = localUrl(localPort, "erp_empty");

export async function startLocalDb({ dir, port, persistent }) {
  // Burada yüklenir: user:admin bu dosyadan yalnızca adresi alır, paketin çıkış uyarısı onda görünmesin.
  const { default: EmbeddedPostgres } = await import("embedded-postgres");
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
    url: (name) => localUrl(port, name),
  };
}
