// Panel grafiklerinin renkleri ve ölçeği. Hem sunucudaki tablolar hem tarayıcıdaki grafikler okur.

/** Kanal eklenme sırasına göre renk alır, büyüklüğüne göre değil. Beşinci ve sonrası gridir; adları tabloda yazar. */
const channelColors = ["#1d3388", "#4a72e0", "#93b0f2", "#a64d79"];
export const channelColor = (index: number) => channelColors[index] ?? "var(--chart-rest)";

/** Satıştan düşülen paylar gri, geriye kalan kâr yeşil. */
export const costColors = { product_cost: "#6f7c99", commission: "#9ba7c1", shipping: "#c5cddd", profit: "var(--chart-2)" };

/** Grafiğin yatay çizgileri: 1, 2 ya da 5 ile başlayan basamaklar (2.000, 4.000…). Zarar varsa eksiye de iner. */
export function niceTicks(values: number[]): number[] {
  const top = Math.max(...values, 0);
  const low = Math.min(...values, 0);
  const rough = (top - low || 4) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, power * [1, 2, 5, 10].find((factor) => power * factor >= rough * 0.999)!);
  const first = Math.floor(low / step);
  const last = Math.max(Math.ceil(top / step), first + 1);
  return Array.from({ length: last - first + 1 }, (_, index) => (first + index) * step);
}
