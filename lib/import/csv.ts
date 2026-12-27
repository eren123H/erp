import { InputError } from "../actions/run";

/** line: satırın Excel'deki numarası. Hata mesajında kullanıcı onu arar. */
export type CsvRow = { line: number; cells: string[] };

/**
 * Dosyanın baytlarını yazıya çevirir. Yeni Excel UTF-8 kaydeder, eskisi Türkçe Windows
 * kodlamasıyla (1254). UTF-8 olarak okunamayan dosya ikincisi sayılır.
 */
export function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    throw new InputError("Bu bir Excel dosyası. Excel'de Farklı Kaydet deyip “CSV UTF-8” olarak kaydedin, onu yükleyin.");
  }
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1254").decode(bytes);
  }
}

/** Ayırıcı, başlık satırında en çok geçendir. Eşitlikte Türkçe Excel'in kullandığı noktalı virgül. */
function findSeparator(text: string): string {
  const header = (text.split("\n").find((line) => line.trim() !== "") ?? "").replace(/"[^"]*"/g, "");
  const count = (separator: string) => header.split(separator).length;
  return [";", "\t", ","].reduce((best, next) => (count(next) > count(best) ? next : best));
}

/** CSV metnini satırlara böler. Boş satırlar atlanır ama numaraları sayılır. */
export function parseCsv(input: string): CsvRow[] {
  const source = input.replace(/\r\n?/g, "\n"); // Windows ve eski Mac satır sonları
  const declared = /^sep=(.)\n/i.exec(source);
  const text = declared ? source.slice(declared[0].length) : source;
  const separator = declared?.[1] ?? findSeparator(text);

  const rows: CsvRow[] = [];
  let line = declared ? 2 : 1;
  let row: CsvRow = { line, cells: [] };
  let cell = "";
  let quotedSince = 0; // tırnak hangi satırda açıldı; 0: tırnak içinde değil

  const endRow = () => {
    row.cells.push(cell);
    cell = "";
    if (row.cells.some((value) => value.trim() !== "")) rows.push(row);
  };

  for (let index = 0; index < text.length; index++) {
    const letter = text[index];
    if (letter === "\n") line++;
    if (quotedSince) {
      if (letter !== '"') cell += letter;
      else if (text[index + 1] === '"') cell += text[++index];
      else quotedSince = 0;
    } else if (letter === '"' && cell === "") quotedSince = line;
    else if (letter === separator) {
      row.cells.push(cell);
      cell = "";
    } else if (letter === "\n") {
      endRow();
      row = { line, cells: [] };
    } else cell += letter;
  }
  if (quotedSince) throw new InputError(`Dosyanın ${quotedSince}. satırında açılan tırnak kapanmamış.`);
  endRow();
  return rows;
}

/**
 * Excel için güvenli yazılış. Barkod, "8-9" gibi beden ve "2301E42" gibi kod ="…" olarak yazılır, yoksa Excel
 * ilkini 8,69E+12, ikincisini 08.Eyl, üçüncüsünü 2,30E+45 yapar. Formülle başlayan metnin önüne tırnak konur ki
 * açan kişide çalışmasın; dosyayı virgülden bölen Excel'de ortadaki parça da hücre olacağı için ayırıcıdan sonra
 * boşluk bırakılır.
 */
function safe(value: string): string {
  if (/^(\d{12,}|0\d+|\d{1,2}[-/]\d{1,2}|\d+(\.\d+)+|\d+E\d+)$/i.test(value)) return `="${value}"`;
  const text = value.replace(/([,;\t])(?=[=+\-@])/g, "$1 ");
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

export const toCsv = (rows: string[][]) =>
  rows.map((row) => row.map((value) => `"${safe(value).replaceAll('"', '""')}"`).join(";")).join("\r\n");
