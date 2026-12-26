"use client";

import { useId, useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Label, LabelList, Pie, PieChart, XAxis, YAxis } from "recharts";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { channelColor, niceTicks } from "@/lib/chart";
import { money, shortDate } from "@/lib/format";
import type { Bucket, ChannelShare, Lens, MetricKey, ShoeSize } from "@/lib/queries/dashboard";
import { cn } from "@/lib/utils";
import { denseTables } from "./dashboard";
import { DataTable } from "./data-table";

type Series = { key: MetricKey; label: string; color: string };

/** Rolün gördüğü çizgiler. */
const seriesOf: Record<Lens, { title: string; isMoney: boolean; series: Series[] }> = {
  profit: {
    title: "Satış ve kâr",
    isMoney: true,
    series: [
      { key: "net_sales", label: "Net satış", color: "var(--chart-1)" },
      { key: "profit", label: "Kâr", color: "var(--chart-2)" },
    ],
  },
  sales: { title: "Net satış", isMoney: true, series: [{ key: "net_sales", label: "Net satış", color: "var(--chart-1)" }] },
  units: {
    title: "Giden ve geri gelen adet",
    isMoney: false,
    series: [
      { key: "units", label: "Kargolanan", color: "var(--chart-1)" },
      { key: "returned", label: "İade gelen", color: "var(--chart-3)" },
    ],
  },
};

const configOf = (series: Series[]): ChartConfig =>
  Object.fromEntries(series.map(({ key, label, color }) => [key, { label, color }]));

const day = (iso: string) => shortDate(new Date(`${iso}T12:00:00Z`));
const rangeLabel = ({ starts_on, ends_on }: Bucket) => (starts_on === ends_on ? day(ends_on) : `${day(starts_on)} – ${day(ends_on)}`);

/** Eksen yazısı: 7500 → "7,5 bin". Tutar değil ölçek çizgisidir, o yüzden kısaltılır. */
const tick = (value: number) =>
  Math.abs(value) >= 1000 ? `${(value / 1000).toLocaleString("tr-TR")} bin` : value.toLocaleString("tr-TR");

export function Swatch({ color, className }: { color: string; className?: string }) {
  return <span aria-hidden="true" className={cn("inline-block size-2.5 shrink-0 rounded-[2px]", className)} style={{ background: color }} />;
}

export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 text-[0.8125rem] font-normal text-muted-foreground">
      {items.map(({ label, color }) => <li key={label} className="flex items-center gap-1.5"><Swatch color={color} />{label}</li>)}
    </ul>
  );
}

/** İpucu kutusundaki satır: renk, ad, tam tutar. */
function TipRow({ color, label, value }: { color: string; label: string; value: string }) {
  return (
    <span className="flex w-full items-center gap-2">
      <Swatch color={color} />
      <span className="text-muted-foreground">{label}</span>
      <span className="ml-auto pl-3 font-semibold tabular-nums">{value}</span>
    </span>
  );
}

/** Dönem boyunca satış ve kâr. "Tablo" aynı rakamları satır satır yazar. */
export function TrendCard({ buckets, lens, className, children }: { buckets: Bucket[]; lens: Lens; className?: string; children?: React.ReactNode }) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const gradientId = useId().replaceAll(":", "");
  const { title, isMoney, series } = seriesOf[lens];
  const show = (bucket: Bucket, key: MetricKey) => {
    const value = bucket.values[key] ?? "";
    return isMoney ? money(value) : value;
  };

  const ticks = niceTicks(buckets.flatMap(({ plot }) => series.map(({ key }) => plot[key] ?? 0)));

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <h2>{title}{isMoney && <span className="text-sm font-normal text-muted-foreground"> TL</span>}</h2>
          {series.length > 1 && <Legend items={series} />}
        </CardTitle>
        <CardAction>
          <div role="group" aria-label="Görünüm" className="flex rounded-sm bg-muted p-0.5 text-[0.8125rem] font-medium">
            {(["chart", "table"] as const).map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={view === name}
                onClick={() => setView(name)}
                className={cn("rounded-sm px-2.5 py-1", view === name ? "bg-card shadow-xs" : "text-muted-foreground hover:text-foreground")}
              >
                {name === "chart" ? "Grafik" : "Tablo"}
              </button>
            ))}
          </div>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col">
        {view === "chart" ? (
          <ChartContainer config={configOf(series)} className="aspect-auto h-52 w-full flex-auto">
            <AreaChart data={buckets} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} accessibilityLayer aria-label={`${title} grafiği. Aynı rakamlar Tablo görünümünde.`}>
              <defs>
                {series.map(({ key }) => (
                  <linearGradient key={key} id={`${gradientId}-${key}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={`var(--color-${key})`} stopOpacity={0.32} />
                    <stop offset="100%" stopColor={`var(--color-${key})`} stopOpacity={0.03} />
                  </linearGradient>
                ))}
              </defs>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="ends_on" tickFormatter={day} tickLine={false} axisLine={false} tickMargin={8} minTickGap={28} />
              <YAxis tickFormatter={tick} tickLine={false} axisLine={false} width={isMoney ? 48 : 28} ticks={ticks} domain={[ticks[0], ticks[ticks.length - 1]]} interval={0} />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    labelFormatter={(_, payload) => payload[0] && rangeLabel(payload[0].payload as Bucket)}
                    formatter={(_value, name, item) => {
                      const line = series.find(({ key }) => key === name);
                      return line && <TipRow color={line.color} label={line.label} value={show(item.payload as Bucket, line.key)} />;
                    }}
                  />
                }
              />
              {series.map(({ key }) => (
                <Area
                  key={key}
                  name={key}
                  dataKey={(bucket: Bucket) => bucket.plot[key]}
                  type="monotone"
                  stroke={`var(--color-${key})`}
                  strokeWidth={2}
                  fill={`url(#${gradientId}-${key})`}
                  isAnimationActive={false}
                />
              ))}
            </AreaChart>
          </ChartContainer>
        ) : (
          <div className="relative min-h-52 flex-1">
            <div className={cn("absolute inset-0 overflow-y-auto", denseTables)} tabIndex={0} role="region" aria-label={`${title} tablosu`}>
            <DataTable
              rows={[...buckets].reverse()}
              rowKey={(bucket) => bucket.starts_on}
              columns={[
                { title: "Tarih", cell: rangeLabel },
                { title: "Sipariş", isNumber: true, cell: (bucket) => bucket.values.orders },
                ...series.map(({ key, label }) => ({ title: label, isNumber: true, cell: (bucket: Bucket) => show(bucket, key) })),
              ]}
            />
            </div>
          </div>
        )}
        {children}
      </CardContent>
    </Card>
  );
}

/** Satışın kanallara dağılımı. Rakamlar altındaki tabloda yazar, bu yüzden ekran okuyucu halkayı atlar. */
export function ChannelDonut({ channels, center, unit }: { channels: ChannelShare[]; center: string; unit: string }) {
  const slices = channels
    .map((row, index) => ({ ...row, fill: channelColor(index) }))
    .filter((row) => row.share > 0);

  return (
    <ChartContainer config={{}} aria-hidden="true" className="mx-auto aspect-square h-36">
      <PieChart accessibilityLayer={false}>
        <ChartTooltip
          content={
            <ChartTooltipContent
              hideLabel
              formatter={(_value, _name, item) => {
                const row = item.payload as ChannelShare & { fill: string };
                return <TipRow color={row.fill} label={row.channel} value={`%${Math.round(row.share)}`} />;
              }}
            />
          }
        />
        <Pie data={slices} rootTabIndex={-1} dataKey="share" nameKey="channel" innerRadius={48} outerRadius={70} strokeWidth={2} stroke="var(--card)" startAngle={90} endAngle={-270} isAnimationActive={false}>
          <Label
            content={({ viewBox }) => {
              if (!viewBox || !("cx" in viewBox) || !("cy" in viewBox)) return null;
              const { cx, cy } = viewBox as { cx: number; cy: number };
              return (
                <text x={cx} y={cy} textAnchor="middle" dominantBaseline="middle">
                  <tspan x={cx} y={cy - 6} className="fill-foreground text-lg font-bold">{center}</tspan>
                  <tspan x={cx} y={cy + 13} className="fill-muted-foreground text-xs">{unit}</tspan>
                </text>
              );
            }}
          />
        </Pie>
      </PieChart>
    </ChartContainer>
  );
}

/** Ayakkabı numaraları: dönemde satılan ve şu an satılabilir adet. */
export function SizeBars({ sizes }: { sizes: ShoeSize[] }) {
  const config = { sold: { label: "Satılan", color: "var(--chart-1)" }, available: { label: "Satılabilir", color: "var(--chart-rest)" } };
  const summary = sizes.map((row) => `${row.size} numara: ${row.sold} satıldı, ${row.available} satılabilir`).join("; ");
  return (
    <ChartContainer config={config} className="aspect-auto h-48 w-full flex-auto">
      <BarChart data={sizes} margin={{ top: 18, right: 0, bottom: 0, left: 0 }} barGap={2} barCategoryGap="22%" accessibilityLayer aria-label={`Ayakkabı numaraları. ${summary}`}>
        <XAxis dataKey="size" tickLine={false} axisLine={false} tickMargin={6} className="font-semibold" />
        <ChartTooltip
          content={
            <ChartTooltipContent
              labelFormatter={(_, payload) => payload[0] && `${(payload[0].payload as ShoeSize).size} numara`}
              formatter={(value, name) => {
                const { label, color } = config[name as keyof typeof config];
                return <TipRow color={color} label={label} value={`${value} adet`} />;
              }}
            />
          }
        />
        {(["sold", "available"] as const).map((key) => (
          <Bar key={key} dataKey={key} name={key} fill={`var(--color-${key})`} maxBarSize={24} radius={[3, 3, 0, 0]} isAnimationActive={false}>
            <LabelList dataKey={key} position="top" offset={4} className="fill-foreground tabular-nums" fontSize={11} />
          </Bar>
        ))}
      </BarChart>
    </ChartContainer>
  );
}
