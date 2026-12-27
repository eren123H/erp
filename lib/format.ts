/** "1234567.5" → "1.234.567,50". Metin üzerinde çalışır, sayıya çevirmez. */
export function money(value: string | null): string {
  if (value === null) return "";
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) return value;
  const [, sign, whole, fraction = ""] = match;
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, ".");
  const text = `${grouped},${fraction.padEnd(2, "0").slice(0, 2)}`;
  return sign && /[1-9]/.test(text) ? `−${text}` : text;
}

/** Tutarı ikiye böler: "130.871" ve ",16". Büyük yazılan rakamda kuruş küçük durur, atılmaz. */
export function moneyParts(value: string): [whole: string, cents: string] {
  const text = money(value);
  return [text.slice(0, -3), text.slice(-3)];
}

const wholeFormat = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0, signDisplay: "negative" });

/** Dar yerler için tam lira: "5224.99" → "5.225". Metni işler, sayıya çevirmez. */
export const wholeMoney = (value: string) => wholeFormat.format(value as Intl.StringNumericLiteral).replace("-", "−");

/** Artı değerlerin başına + koyar: "+2.200,00" */
export function signedMoney(value: string): string {
  const text = money(value);
  return text.startsWith("−") || !/[1-9]/.test(text) ? text : `+${text}`;
}

export function signed(value: number): string {
  if (value === 0) return "0";
  return value > 0 ? `+${value}` : `−${Math.abs(value)}`;
}

/** "18.00" → "%18", "21.50" → "%21,5" */
export function percent(value: string | null): string {
  if (value === null) return "";
  const text = value.includes(".") ? value.replace(/0+$/, "").replace(/\.$/, "") : value;
  return text.startsWith("-") ? `−%${text.slice(1).replace(".", ",")}` : `%${text.replace(".", ",")}`;
}

/** "18.00" → "18", "21.50" → "21,5" (oran kutusunun ilk değeri) */
export const rateInput = (value: string) => percent(value).slice(1);

export const isNegative = (value: string) => value.startsWith("-") && /[1-9]/.test(value);
export const isZero = (value: string) => !/[1-9]/.test(value);

const timeZone = "Europe/Istanbul";
const dateFormat = new Intl.DateTimeFormat("tr-TR", { timeZone, day: "numeric", month: "long" });
const shortDateFormat = new Intl.DateTimeFormat("tr-TR", { timeZone, day: "numeric", month: "short" });
const todayFormat = new Intl.DateTimeFormat("tr-TR", { timeZone, day: "numeric", month: "long", weekday: "long" });
const dateTimeFormat = new Intl.DateTimeFormat("tr-TR", {
  timeZone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
});

export const date = (value: Date) => dateFormat.format(value);
/** "14 Ara": grafiğin altı gibi dar yerler */
export const shortDate = (value: Date) => shortDateFormat.format(value);
/** "26 Aralık Cumartesi" */
export const dayName = (value: Date) => todayFormat.format(value);
export const dateTime = (value: Date) => dateTimeFormat.format(value);

/** Kullanıcının yazdığı tutar: "1.250,50", "1250,5" ya da "1250.50" → "1250.50" */
export function parseMoney(input: string): string | null {
  const text = input.trim().replace(/^−/, "-");
  if (/^-?\d{1,12}(,\d{1,2})?$/.test(text)) return text.replace(",", ".");
  if (/^-?\d{1,3}(\.\d{3}){1,3}(,\d{1,2})?$/.test(text)) return text.replaceAll(".", "").replace(",", ".");
  if (/^-?\d{1,12}\.\d{1,2}$/.test(text)) return text;
  return null;
}

/** "1688.00" → "1688,00" (tutar kutusunun ilk değeri) */
export const moneyInput = (value: string) => value.replace(".", ",");

const letterSizes = ["XXXS", "XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL", "4XL", "5XL", "6XL"];
/** "2XL" ile "XXL", "3xs" ile "XXXS" aynı bedendir. */
const sizeRank = (size: string) =>
  letterSizes.indexOf(size.toUpperCase().replace(/^([23])X(?=[SL]$)/, (_, count) => "X".repeat(Number(count))));

/** Bedenleri rafta durduğu sırayla dizer: 40, 41, 42 … S, M, L, XL */
export function compareSizes(a: string, b: string): number {
  const [ia, ib] = [sizeRank(a), sizeRank(b)];
  if (ia >= 0 && ib >= 0) return ia - ib;
  return a.localeCompare(b, "tr", { numeric: true });
}
