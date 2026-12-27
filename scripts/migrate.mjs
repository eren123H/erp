// db/migrations içindeki numaralı SQL dosyalarını sırayla uygular.
// Uygulanan her dosya schema_migrations tablosuna yazılır, ikinci kez çalışmaz.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const migrationsDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../db/migrations",
);

export async function migrate(connectionString) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  const applied = [];
  try {
    await client.query(`create table if not exists schema_migrations (
      name text primary key,
      applied_at timestamptz not null default now()
    )`);
    const done = new Set(
      (await client.query("select name from schema_migrations")).rows.map(
        (row) => row.name,
      ),
    );
    const files = (await readdir(migrationsDir))
      .filter((name) => name.endsWith(".sql"))
      .sort();
    for (const name of files) {
      if (done.has(name)) continue;
      const sql = await readFile(path.join(migrationsDir, name), "utf8");
      // Dosyanın tamamı tek işlem: yarıda hata olursa hiçbir satırı kalmaz.
      await client.query("begin");
      try {
        await client.query(sql);
        await client.query("insert into schema_migrations (name) values ($1)", [
          name,
        ]);
        await client.query("commit");
      } catch (error) {
        await client.query("rollback");
        error.message = `${name}: ${error.message}`;
        throw error;
      }
      applied.push(name);
    }
  } finally {
    await client.end();
  }
  return applied;
}

/** Boş veritabanını demo yapar, demoyu başa döndürür. İçinde gerçek kayıt varsa veritabanı reddeder. */
export async function resetDemo(connectionString) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query("update app_settings set is_demo = true");
    await client.query("select reset_demo()");
  } finally {
    await client.end();
  }
}

// Komut satırından: node --env-file=.env.local scripts/migrate.mjs [--demo]
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL tanımlı değil. .env.example dosyasına bak.");
    process.exit(1);
  }
  const applied = await migrate(url);
  console.log(
    applied.length ? `Uygulandı: ${applied.join(", ")}` : "Şema zaten güncel.",
  );
  if (process.argv.includes("--demo")) {
    await resetDemo(url);
    console.log("Demo verisi yüklendi.");
  }
}
