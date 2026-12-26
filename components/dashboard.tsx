import { ArrowDown, ArrowUp, ChevronRight } from "lucide-react";
import Link from "next/link";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { costColors } from "@/lib/chart";
import { isNegative, isZero, money, moneyParts, percent } from "@/lib/format";
import type { Bucket, CostPart, Metric, MetricKey } from "@/lib/queries/dashboard";
import { cn } from "@/lib/utils";

/** Panelin bir kutusu: başlık, varsa ilgili ekrana giden bağlantı, içerik. */
export function Panel({ title, note, href, linkText = "Hepsi", className, children }: {
  title: string;
  note?: string;
  href?: string;
  linkText?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>
          <h2>{title}{note && <span className="text-sm font-normal text-muted-foreground"> {note}</span>}</h2>
        </CardTitle>
        {href && <CardAction><Link href={href} className="link text-sm">{linkText}<span className="sr-only">: {title}</span></Link></CardAction>}
      </CardHeader>
      <CardContent className={cn("@container/panel flex min-w-0 flex-1 flex-col", denseTables)}>{children}</CardContent>
    </Card>
  );
}

/** Paneldeki tablolar liste ekranlarından daha sık dizilir. */
export const denseTables =
  "[&_table]:text-sm [&_td]:px-1.5 [&_td]:py-1.5 [&_th]:h-7 [&_th]:px-1.5 [&_th]:text-[0.8125rem] [&_:is(td,th):first-child]:pl-0 [&_:is(td,th):last-child]:pr-0";

type Kind = "money" | "count" | "rate";
const metricInfo: Record<MetricKey, { label: string; kind: Kind; color: string; isBadWhenUp?: boolean }> = {
  net_sales: { label: "Net satış", kind: "money", color: "var(--chart-1)" },
  profit: { label: "Kâr", kind: "money", color: "var(--chart-2)" },
  margin: { label: "Kâr oranı", kind: "rate", color: "var(--chart-2)" },
  orders: { label: "Kargolanan sipariş", kind: "count", color: "var(--chart-1)" },
  units: { label: "Kargolanan adet", kind: "count", color: "var(--chart-1)" },
  basket: { label: "Ortalama sepet", kind: "money", color: "var(--chart-1)" },
  returned: { label: "İade gelen adet", kind: "count", color: "var(--chart-3)", isBadWhenUp: true },
  return_rate: { label: "İade oranı", kind: "rate", color: "var(--chart-3)", isBadWhenUp: true },
};

function MetricValue({ value, kind }: { value: string | null; kind: Kind }) {
  if (value === null) return <span className="text-muted-foreground">Yok</span>;
  if (kind === "rate") return percent(value);
  if (kind === "count") return value;
  const [whole, cents] = moneyParts(value);
  return <>{whole}<span className="text-sm font-semibold text-muted-foreground">{cents} TL</span></>;
}

/** Önceki döneme göre fark. Renk yöne değil sonuca bakar: iadenin artması kırmızıdır. */
function Change({ value, kind, isBadWhenUp = false }: { value: string; kind: Kind; isBadWhenUp?: boolean }) {
  if (isZero(value)) return <span className="text-muted-foreground">{kind === "rate" ? "0 puan" : "%0"}</span>;
  const isDown = isNegative(value);
  const size = value.replace("-", "");
  const Icon = isDown ? ArrowDown : ArrowUp;
  return (
    <span className={cn("inline-flex items-center gap-0.5 font-semibold", isDown === isBadWhenUp ? "text-good" : "text-destructive")}>
      <Icon aria-hidden="true" className="size-3.5" strokeWidth={2.5} />
      {kind === "rate" ? `${percent(size).slice(1)} puan` : percent(size)}
      <span className="sr-only">{isDown ? " azaldı" : " arttı"}</span>
    </span>
  );
}

/** Rakamın dönem içindeki seyri. Yalnızca şekli gösterir, değerler büyük grafikte. */
function Sparkline({ points, color }: { points: (number | null | undefined)[]; color: string }) {
  const known = points.flatMap((y, x) => (y === null || y === undefined ? [] : [{ x, y }]));
  if (known.length < 2) return <div className="h-7" />;
  const top = Math.max(...known.map(({ y }) => y), 0);
  const low = Math.min(...known.map(({ y }) => y), 0);
  const place = ({ x, y }: { x: number; y: number }) =>
    `${((100 * x) / (points.length - 1)).toFixed(1)},${(26 - (24 * (y - low)) / (top - low || 1)).toFixed(1)}`;
  const line = known.map(place).join(" ");
  return (
    <svg viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true" className="h-7 w-full overflow-visible">
      <polygon points={`${place(known[0]).split(",")[0]},28 ${line} ${place(known.at(-1)!).split(",")[0]},28`} fill={color} opacity="0.12" />
      <polyline points={line} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** En üstteki rakam şeridi. Tek kart, ince çizgilerle bölünür. */
export function MetricStrip({ metrics, buckets }: { metrics: Metric[]; buckets: Bucket[] }) {
  return (
    <Card className="py-0">
      <dl className="flex flex-wrap gap-px bg-border">
        {metrics.map(({ key, value, change }) => {
          const { label, kind, color, isBadWhenUp } = metricInfo[key];
          return (
            <div key={key} className="flex min-w-0 flex-[1_1_9.5rem] flex-col bg-card px-4 pt-2.5 pb-2">
              <dt className="text-[0.8125rem] text-muted-foreground">{label}</dt>
              <dd className="flex flex-1 flex-col justify-between">
                <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                  <span className="text-xl font-bold whitespace-nowrap tabular-nums"><MetricValue value={value} kind={kind} /></span>
                  {change !== null && <span className="text-[0.8125rem] whitespace-nowrap"><Change value={change} kind={kind} isBadWhenUp={isBadWhenUp} /></span>}
                </div>
                <div className="mt-1"><Sparkline points={buckets.map((bucket) => bucket.plot[key])} color={color} /></div>
              </dd>
            </div>
          );
        })}
      </dl>
    </Card>
  );
}

const costLabels: Record<CostPart["key"], string> = {
  product_cost: "Ürün maliyeti",
  commission: "Komisyon",
  shipping: "Kargo",
  profit: "Kâr",
};

/** Net satışın nereye gittiği: tek çubuk, geriye kalan kâr yeşil. */
export function CostSplit({ parts }: { parts: CostPart[] }) {
  if (parts.length === 0) return null;
  return (
    <section className="mt-3 border-t pt-2.5">
      <h3 className="text-sm font-semibold">100 liralık satıştan geriye ne kalıyor?</h3>
      <div className="mt-2 flex h-3.5 gap-0.5" aria-hidden="true">
        {parts.filter((part) => part.share > 0).map(({ key, share }) => (
          <div key={key} className="min-w-0.5 first:rounded-l-sm last:rounded-r-sm" style={{ flexGrow: share, flexBasis: 0, background: costColors[key] }} />
        ))}
      </div>
      <dl className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-[0.8125rem]">
        {parts.map(({ key, percent: part, amount }) => (
          <div key={key} className="flex items-center gap-1.5" title={`${money(amount)} TL`}>
            <span aria-hidden="true" className="size-2.5 rounded-[2px]" style={{ background: costColors[key] }} />
            <dt className="text-muted-foreground">{costLabels[key]}</dt>
            <dd className={cn("font-semibold tabular-nums", isNegative(amount) && "text-destructive")}>{percent(part).replace("%", "")} TL</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export type WorkRow = { key: string; value: string; text: string; href: string; isDone: boolean };

/** Bekleyen işler. Biten iş soluk kalır, satır yerinden oynamaz. */
export function WorkList({ rows }: { rows: WorkRow[] }) {
  return (
    <ul className="-my-1 flex flex-1 flex-col">
      {rows.map(({ key, value, text, href, isDone }) => (
        <li key={key} className="flex max-h-14 flex-1 border-b last:border-0">
          <Link href={href} className="group -mx-2 flex min-h-11 flex-1 items-center gap-2 rounded-sm px-2 py-1 @min-[60rem]:min-h-0 hover:bg-muted">
            <strong className={cn("min-w-8 shrink-0 text-lg leading-none tabular-nums", isDone && "font-medium text-muted-foreground")}>{value}</strong>
            <span className={cn("leading-snug", isDone && "text-muted-foreground")}>{text}</span>
            <ChevronRight aria-hidden="true" className="ml-auto size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Yatay çubuklu kısa liste: iade nedenleri gibi. */
export function BarList({ rows, color }: { rows: { key: string; label: string; value: string; share: number }[]; color: string }) {
  return (
    <ul className="flex flex-1 flex-col gap-3.5">
      {rows.map(({ key, label, value, share }) => (
        <li key={key}>
          <div className="flex justify-between gap-3"><span>{label}</span><strong className="tabular-nums">{value}</strong></div>
          <div className="mt-1 h-2 rounded-sm bg-muted"><div className="h-full rounded-sm" style={{ width: `${share}%`, background: color }} /></div>
        </li>
      ))}
    </ul>
  );
}
