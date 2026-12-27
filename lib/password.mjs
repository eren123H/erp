// Şifre özeti ve şifre kuralları. Hem site hem `npm run user:admin` kullanır; terminal komutu
// TypeScript okuyamadığı için bu dosya .mjs'dir.
import { randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const derive = /** @type {(password: string, salt: Buffer, length: number, options: import("node:crypto").ScryptOptions) => Promise<Buffer>} */ (promisify(scrypt));

// scrypt bilerek yavaş ve bellek isteyen bir hesaptır: veritabanı çalınsa bile şifreler tek tek denenemesin.
// Ayar, OWASP'ın önerdiği eşdeğerlerden biri. Node'un varsayılan bellek sınırı buna yetmez, maxmem elle verilir.
const [N, r, p] = [2 ** 15, 8, 3];
const maxmem = 64 * 1024 * 1024;
const keyLength = 32;

/**
 * Aynı harfi iki parça yazan klavyede, kopyalarken gelen boşlukta ve görünmeyen karakterde şifre değişmesin.
 * @param {string} password
 */
export const clean = (password) => password.replace(/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, "").normalize("NFKC").trim();

/** Şifreden geri çevrilemeyen özet. Ayarı yanında durur; ileride değişirse eskiler yine okunur. @param {string} password */
export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await derive(clean(password), salt, keyLength, { N, r, p, maxmem });
  return ["scrypt", N, r, p, salt.toString("base64"), key.toString("base64")].join("$");
}

// Kayıtlı olmayan ad için de aynı hesap yapılır; yoksa hızlı gelen yanıt adın kayıtlı olmadığını ele verirdi.
const nobody = ["scrypt", N, r, p, randomBytes(16).toString("base64"), randomBytes(keyLength).toString("base64")].join("$");

/** @param {string} password @param {string | null} stored veritabanındaki özet; kişi yoksa null */
export async function verifyPassword(password, stored) {
  const [, n, blockSize, parallel, salt, key] = (stored ?? nobody).split("$");
  const expected = Buffer.from(key ?? "", "base64");
  if (expected.length !== keyLength) return false;
  const given = await derive(clean(password), Buffer.from(salt, "base64"), keyLength, { N: Number(n), r: Number(blockSize), p: Number(parallel), maxmem });
  return timingSafeEqual(given, expected) && stored !== null;
}

/** Türkçe harf ve yazım farkını siler: "Şifre 123!" → "sifre123". @param {string} text */
const fold = (text) =>
  text.toLocaleLowerCase("tr").replaceAll("ı", "i").normalize("NFD").replace(/[^a-z0-9]/g, "");

/** Çok bilinen parçalar. Tam bir sızıntı listesi değildir; akla ilk gelen kalıpları yakalar. */
const known = [
  "correcthorsebatterystaple", "dokuzuncukulvar", "dokuzuncu", "kulvar", "password", "passw0rd", "yonetici", "iloveyou",
  "welcome", "letmein", "parola", "sifre", "admin", "qwerty", "asdf", "zxcv", "1q2w3e4r", "1qaz", "2wsx", "3edc", "4rfv", "5tgb",
];
const rows = ["01234567890123456789", "abcdefghijklmnopqrstuvwxyz", "qwertyuiopgu", "asdfghjklsi", "zxcvbnmoc"];
const sequences = rows.flatMap((row) => [row, [...row].reverse().join("")]);

/** Bilinen parçalar ve "4567", "tyui" gibi sıralar atılınca geriye ne kaldı? @param {string} text */
function leftover(text) {
  let rest = known.reduce((value, word) => value.replaceAll(word, " "), text);
  for (let start = 0; start < rest.length; start++) {
    let end = start + 4;
    while (end <= rest.length && sequences.some((row) => row.includes(rest.slice(start, end)))) end++;
    if (end > start + 4) rest = `${rest.slice(0, start)} ${rest.slice(end - 1)}`;
  }
  return rest.replaceAll(" ", "");
}

/** Şifre kabul edilmiyorsa nedeni, ediliyorsa null. @param {string} password @param {string} username @returns {string | null} */
export function passwordProblem(password, username) {
  const text = clean(password);
  const length = [...text].length;
  if (length < 15) return "Şifre en az 15 karakter olmalı. Üç dört kelimelik bir cümle hem uzun hem akılda kalır.";
  if (length > 200) return "Şifre en fazla 200 karakter olabilir.";
  const lower = text.toLocaleLowerCase("tr");
  const name = username.toLocaleLowerCase("tr");
  // "e.k" gibi adın simgeleri atılınca iki harf kalır; o iki harf her cümlede geçer.
  const plainName = fold(username);
  if (lower.includes(name) || (plainName.length >= 3 && fold(text).includes(plainName))) return "Kullanıcı adınız şifrenin içinde geçmemeli.";
  // Harf ve rakamı az, simgesi çok olan şifrede fold neredeyse boş kalır; o zaman metnin kendisine bakılır.
  const core = fold(text).length >= 8 ? fold(text) : lower;
  if (new Set(core).size < 5 || /^(.{1,8}?)\1+$/.test(core) || leftover(core).length < 8) {
    return "Bu şifre çok bilinen bir kalıp. Yalnızca sizin aklınıza gelecek üç dört kelimelik bir cümle yazın.";
  }
  return null;
}

/** Yöneticinin çalışana vereceği şifre: "k7pm-4xqd-9rtw-h2fn". Okurken karışan i, l, o, 0 ve 1 yoktur. */
export function temporaryPassword() {
  const letters = "abcdefghjkmnpqrstuvwxyz23456789";
  return Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => letters[randomInt(letters.length)]).join("")).join("-");
}
