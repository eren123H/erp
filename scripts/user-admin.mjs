// İlk yöneticiyi açar; yöneticinin unuttuğu şifreyi de yeniler. Siteden yapılamaz: "siteyi ilk açan yönetici
// olur" denseydi, internette ilk açan başkası olabilirdi. Bunu ancak veritabanının adresini bilen çalıştırır.
//   npm run user:admin              .env.local'deki veritabanı
//   npm run user:admin -- --empty   bu bilgisayardaki boş kurulum (npm run dev:local -- --empty açıkken)
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import pg from "pg";
import { hashPassword, passwordProblem } from "../lib/password.mjs";
import { emptyUrl } from "./local-db.mjs";

const isEmpty = process.argv.includes("--empty");
if (!isEmpty && !process.env.DATABASE_URL) {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // Dosya yoksa aşağıda söylenir.
  }
}
const connectionString = isEmpty ? emptyUrl : process.env.DATABASE_URL;

function stop(message) {
  console.error(message);
  process.exit(1);
}
if (!connectionString) {
  stop("DATABASE_URL tanımlı değil. .env.local dosyasını doldurun; bu bilgisayardaki boş kurulum içinse: npm run user:admin -- --empty");
}

// Şifre sorulurken yazılanlar ekrana basılmaz.
let isHidden = false;
const screen = new Writable({
  write(chunk, _, done) {
    if (!isHidden) process.stdout.write(chunk);
    done();
  },
});
const keyboard = createInterface({ input: process.stdin, output: screen, terminal: process.stdin.isTTY });
const answers = keyboard[Symbol.asyncIterator]();
async function ask(question, hidden = false) {
  process.stdout.write(question);
  isHidden = hidden;
  const { value, done } = await answers.next();
  isHidden = false;
  if (hidden) process.stdout.write("\n");
  if (done) stop("\nYarıda kesildi, hiçbir şey değişmedi.");
  return hidden ? value : value.trim();
}

try {
  const { protocol, hostname, pathname } = new URL(connectionString);
  // Bir çizgisi düşmüş adres de çözülür, ama şifre veritabanı adının içinde kalır.
  if (!/^postgres(ql)?:$/.test(protocol) || !hostname || !/^\/[^/:@]+$/.test(pathname)) throw new Error("biçimi yanlış");
  console.log(`Veritabanı: ${decodeURIComponent(pathname.slice(1))} (${hostname})`);
} catch {
  // Hatanın kendisi yazılmaz: içinde adres, yani veritabanının şifresi geçer.
  stop("DATABASE_URL okunamadı. Adresi Neon'un verdiği gibi, eksiksiz kopyalayın.");
}

const client = new pg.Client({ connectionString });
try {
  await client.connect();
} catch (error) {
  stop(isEmpty
    ? "Boş kurulum açık değil. Önce başka bir terminalde şunu çalıştırın: npm run dev:local -- --empty"
    : `Veritabanına bağlanılamadı: ${error.message}`);
}

try {
  if ((await client.query("select is_demo() as demo")).rows[0].demo) {
    stop("Bu veritabanı demo. Demoda kullanıcı açılmaz, ziyaretçi rolünü seçer.");
  }
  const username = await ask("Kullanıcı adı: ");
  if (!/^[a-zA-Z0-9çğıöşüÇĞİÖŞÜ._-]{3,30}$/.test(username)) {
    stop("Kullanıcı adı 3-30 karakter olmalı; harf, rakam, nokta, tire ve alt çizgi kullanılabilir.");
  }
  const { rows: [user] } = await client.query("select id, name, username from users where same_key(username) = same_key($1)", [username]);
  let name = user?.name;
  if (user) {
    const answer = await ask(`“${user.username}” kayıtlı (${user.name}). Şifresi yenilenecek, hesabı açılacak ve yönetici olacak. Devam? (e/h) `);
    if (answer.toLocaleLowerCase("tr") !== "e") stop("Hiçbir şey değişmedi.");
  } else {
    name = await ask("Adı soyadı: ");
    if (name.length < 2 || name.length > 60) stop("Ad 2-60 karakter olmalı.");
  }
  const password = await ask("Şifre (en az 15 karakter, yazarken görünmez): ", true);
  const problem = passwordProblem(password, username);
  if (problem) stop(problem);
  if ((await ask("Şifre, bir daha: ", true)) !== password) stop("İki şifre aynı değil, hiçbir şey değişmedi.");
  const hash = await hashPassword(password);

  await client.query("begin");
  await client.query("select set_config('erp.terminal', 'on', true)");
  if (user) {
    await client.query(
      `update users set password_hash = $2, password_expires_at = null, is_active = true,
              roles = case when 'admin' = any(roles) then roles else roles || 'admin'::actor_role end
        where id = $1`,
      [user.id, hash],
    );
  } else {
    await client.query("insert into users (username, name, roles, password_hash) values ($1, $2, '{admin}', $3)", [username, name, hash]);
  }
  await client.query("commit");
  console.log(`${name} yönetici. Siteye “${user?.username ?? username}” adıyla girebilir.`);
} catch (error) {
  stop(`Kaydedilemedi, hiçbir şey değişmedi: ${error.message}`);
} finally {
  keyboard.close();
  await client.end();
}
