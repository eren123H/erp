import Link from "next/link";
import { money } from "@/lib/format";
import type { PayoutItem } from "@/lib/queries/accounting";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "./ui/table";

/** Hakedişteki siparişler ve iadeler, kesintileriyle. */
export function PayoutItems({ items, expected }: { items: PayoutItem[]; expected: string }) {
  return (
    <Table className="text-[0.9375rem]">
      <TableHeader>
        <TableRow>
          <TableHead>Sipariş</TableHead>
          <TableHead className="num">Tutar</TableHead>
          <TableHead className="num">Komisyon</TableHead>
          <TableHead className="num">Kargo</TableHead>
          <TableHead className="num">Stopaj</TableHead>
          <TableHead className="num">Yatması gereken</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((item, index) => (
          <TableRow key={index}>
            <TableCell>
              <Link className="link" href={`/orders/${item.sales_order_id}`}>{item.sales_order_id}</Link>
              {item.is_return && " iadesi"}
            </TableCell>
            <TableCell className="num">{money(item.gross)}</TableCell>
            <TableCell className="num">{money(item.commission)}</TableCell>
            <TableCell className="num">{money(item.shipping)}</TableCell>
            <TableCell className="num">{money(item.withholding)}</TableCell>
            <TableCell className="num font-semibold">{money(item.net)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
      <TableFooter className="border-t-2 border-foreground bg-transparent">
        <TableRow className="font-bold hover:bg-transparent">
          <TableCell colSpan={5}>Toplam</TableCell>
          <TableCell className="num">{money(expected)}</TableCell>
        </TableRow>
      </TableFooter>
    </Table>
  );
}

/** Farkın yazıyla hali: eksik kırmızı, tam sessiz. */
export function DifferenceText({ difference }: { difference: string }) {
  if (!/[1-9]/.test(difference)) return <span className="text-muted-foreground">Tam yattı</span>;
  return difference.startsWith("-")
    ? <span className="font-semibold text-primary">{money(difference.slice(1))} fazla</span>
    : <span className="font-semibold text-destructive">{money(difference)} eksik</span>;
}
