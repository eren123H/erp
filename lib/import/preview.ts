import { createHash } from "node:crypto";
import { sameKey, visible } from "../actions/input";
import { InputError } from "../actions/run";
import { decode, parseCsv } from "./csv";

export type RowStatus = "new" | "change" | "same" | "error";
/** isWarning: satır kaydedilir ama notu okunmalı; önizlemede üste çıkar. */
export type PreviewRow = { line: number; status: RowStatus; cells: string[]; note: string; isWarning?: boolean };
export type Preview = {
  /** isExtra: telefonda gizlenen sütun. */
  columns: { title: string; isNumber?: boolean; isExtra?: boolean }[];
  rows: PreviewRow[];
  /** Dosyada olup okunmayan sütunlar: programın tanımadığı ya da daha uygunu bulunan. */
  ignored: string[];
  /** Kullanıcının gördüğü önizlemenin özeti. Onayla birlikte geri gelir; tutmazsa arada bir şey değişmiştir. */
  seen: string;
};
export type ImportResult = { ok: boolean; message: string; href?: string; preview?: Preview };

/** Dosyadaki bir sütun. aliases: başlıkta kabul edilen başka yazılışlar, en açık olandan başlayarak. */
export type FileColumn = { title: string; aliases?: string[]; required?: boolean };
export type FileRow<Key extends string> = { line: number } & Record<Key, string>;

const maxRows = 2000;
const maxBytes = 900_000;

/**
 * Başlıkta Türkçe harf farkı ve noktalama önemsizdir: "SATIS FIYATI" tanınır. TL, EU, "(adet)" ve "(SKU)" gibi
 * zaten beklenen ekler atılır. Başka her ek ("USD", "Liste") başlıkta kalır, çünkü anlamı değiştirebilir.
 */
const headerKey = (value: string) => {
  const words = sameKey(value).normalize("NFD").replace(/\p{M}/gu, "")
    .replace(/\((adet|ean|ean-?13|sku|zorunlu)\)/g, " ")
    .replace(/\bkdv['’]?li\b/g, "kdv dahil").replace(/\bkdv['’]?siz\b/g, "kdv haric")
    .replaceAll("₺", " tl ").replace(/[()%.:*,/]/g, " ");
  const isVat = /^\s*kdv\b/.test(words); // "KDV (TL)" oran değil tutardır, KDV sütunu sanılmasın
  return words.replace(isVat ? /\beu\b/g : /\b(tl|try|eu)\b/g, " ").replace(/\s+/g, " ").trim();
};

export async function readFile(form: FormData): Promise<string> {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) throw new InputError("Bir CSV dosyası seçin.");
  if (file.size > maxBytes) throw new InputError("Dosya çok büyük. En fazla 2.000 satırlık parçalar halinde yükleyin.");
  return decode(new Uint8Array(await file.arrayBuffer()));
}

/** Excel barkodu sayıya çevirmesin diye ="869…" yazılabilir; dışarı verirken eklenen tek tırnak da silinir. */
const cleanCell = (value: string) => visible(value).replace(/^="(.*)"$/, "$1").replace(/^'(?=[=+\-@])/, "");

/** Başlığa bakıp sütunları bulur, satırları adlı alanlara çevirir. Tanınmayan sütunun içeriği hiç alınmaz. */
export function readRows<Key extends string>(text: string, columns: Record<Key, FileColumn>) {
  const [header, ...body] = parseCsv(text);
  if (!header) throw new InputError("Dosya boş.");
  const keys = Object.keys(columns) as Key[];
  const titles = header.cells.map(headerKey);
  // Yazılışlar sırayla aranır: "Fiyat" ile "Satış fiyatı" birlikteyse ikincisi okunur, öteki okunmayanlara yazılır.
  const names = keys.map((key) => [columns[key].title, ...(columns[key].aliases ?? [])].map(headerKey));
  const positions = names.map((accepted) => {
    const found = accepted.find((name) => titles.includes(name));
    if (found === undefined) return -1;
    const position = titles.indexOf(found);
    const twin = titles.lastIndexOf(found);
    if (twin !== position) {
      throw new InputError(`Dosyada “${visible(header.cells[position])}” ve “${visible(header.cells[twin])}” sütunları aynı sayılıyor. Hangisinin okunacağı belli değil, birini silin.`);
    }
    return position;
  });
  const missing = keys.filter((key, index) => columns[key].required && positions[index] < 0);
  if (missing.length) {
    throw new InputError(`Dosyada şu sütunlar yok: ${missing.map((key) => columns[key].title).join(", ")}. Başlıklar ilk satırda olmalı.`);
  }
  // "Kritik sınır (depo)" ya da "Satış fiyatı (Net)": eki tanınmayan sütun sessizce atlanmaz, yerine daha zayıf adlısı okunmaz.
  const bare = header.cells.map((cell) => headerKey(cell.replace(/\([^()]*\)/g, " ")));
  names.forEach((accepted, index) => {
    const rank = positions[index] < 0 ? accepted.length : accepted.indexOf(titles[positions[index]]);
    const noted = bare.findIndex((title, position) => title !== titles[position] && accepted.slice(0, rank).includes(title));
    if (noted < 0) return;
    const { title } = columns[keys[index]];
    throw new InputError(`“${visible(header.cells[noted])}” sütunu “${title}” olarak okunsun mu, belli değil. Okunacaksa başlığını “${title}” yapın, okunmayacaksa sütunu dosyadan silin.`);
  });
  if (body.length === 0) throw new InputError("Dosyada başlıktan başka satır yok.");
  if (body.length > maxRows) throw new InputError("Bir dosyada en fazla 2.000 satır olabilir. Dosyayı bölün.");
  return {
    rows: body.map(({ line, cells }) => ({
      line,
      ...Object.fromEntries(keys.map((key, index) => [key, cleanCell(cells[positions[index]] ?? "")])),
    })) as FileRow<Key>[],
    ignored: header.cells.map(visible).filter((title, index) => title && !positions.includes(index)),
  };
}

/** Bir satırdaki bütün hataları toplar; ilk hatada durmaz ki kullanıcı dosyayı bir kerede düzeltsin. */
export function collector() {
  const errors: string[] = [];
  return {
    errors,
    read<T>(read: () => T): T | undefined {
      try {
        return read();
      } catch (error) {
        if (!(error instanceof InputError)) throw error;
        errors.push(error.message);
      }
    },
  };
}

/** Kaydedilecek veri de özete girer: önizlemede görünmeyen bir fark bile onayı geçersiz kılar. */
export function makePreview(preview: Omit<Preview, "seen">, data: unknown): Preview {
  const seen = createHash("sha256").update(JSON.stringify([preview, data])).digest("hex");
  return { ...preview, seen };
}
