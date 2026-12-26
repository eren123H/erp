import Link from "next/link";
import { listLimit, pageSize } from "@/lib/params";
import { cn } from "@/lib/utils";
import { ScrollStrip } from "./scroll-strip";

/** Adresi kurar; boş değerler ve ilk sayfa yazılmaz. */
export function hrefWith(path: string, params: Record<string, string | number>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== "" && !(key === "page" && value === 1)) search.set(key, String(value));
  }
  return search.size ? `${path}?${search}` : path;
}

export type FilterOption = { label: string; href: string; active: boolean; count?: number };

/** Tıklayınca listeyi süzen seçenekler. */
export function FilterLinks({ label, options }: { label: string; options: FilterOption[] }) {
  return (
    <nav aria-label={label} className="min-w-0">
      <ScrollStrip active={options.find((option) => option.active)?.label} className="gap-1 sm:flex-wrap">
        {options.map((option) => (
          <li key={option.label} className="shrink-0">
            <Link
              href={option.href}
              aria-current={option.active ? "true" : undefined}
              className={cn(
                "block px-2.5 py-1.5 font-medium outline-offset-[-2px] hover:bg-accent",
                option.active && "bg-secondary text-secondary-foreground",
              )}
            >
              {option.label}
              {option.count !== undefined && <span className="ml-1.5 tabular-nums opacity-80">{option.count}</span>}
            </Link>
          </li>
        ))}
      </ScrollStrip>
    </nav>
  );
}

/** Sayfalanmayan liste sınıra dayandıysa bunu söyler. */
export function LimitNote({ rows }: { rows: unknown[] }) {
  if (rows.length < listLimit) return null;
  return <p className="mt-3 text-sm text-muted-foreground">Son {listLimit} kayıt gösteriliyor.</p>;
}

export function Pager({ page, total, hrefFor }: { page: number; total: number; hrefFor: (page: number) => string }) {
  const last = Math.max(1, Math.ceil(total / pageSize));
  if (last === 1) return null;
  return (
    <nav aria-label="Sayfalar" className="mt-4 flex flex-wrap items-center justify-between gap-3">
      <p className="text-muted-foreground tabular-nums">
        {total} kayıt, sayfa {page}/{last}
      </p>
      <div className="flex gap-4">
        {page > 1 && <Link className="link py-1" href={hrefFor(Math.min(page - 1, last))}>Önceki</Link>}
        {page < last && <Link className="link py-1" href={hrefFor(page + 1)}>Sonraki</Link>}
      </div>
    </nav>
  );
}
