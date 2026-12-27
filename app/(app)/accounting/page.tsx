import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { hrefWith, Pager } from "@/components/filters";
import { Empty, PageHeader } from "@/components/page-header";
import { Sheet } from "@/components/slip";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dateTime, money } from "@/lib/format";
import { journalKindLabels, whoLabel } from "@/lib/labels";
import { lastPage, pageNumber, param } from "@/lib/params";
import { listEntries } from "@/lib/queries/accounting";
import { requirePermission } from "@/lib/session";

export const metadata: Metadata = { title: "Fişler" };

export default async function EntriesPage({ searchParams }: PageProps<"/accounting">) {
  await requirePermission("accounting.view");
  const params = await searchParams;
  const kind = param(params, "kind");
  const page = pageNumber(params);
  const { rows, total } = await listEntries({ kind, page });
  if (page > lastPage(total)) redirect(hrefWith("/accounting", { kind, page: lastPage(total) }));

  return (
    <>
      <PageHeader title="Fişler" description="Fişleri kimse elle yazmaz. Stoku ya da parayı değiştiren her işlem kendi fişini üretir; fiş silinmez, değiştirilmez." />
      <Sheet>
        <form key={kind} className="mb-3 flex flex-wrap items-center gap-2">
          <NativeSelect name="kind" defaultValue={kind} aria-label="Fiş türü">
            <option value="">Bütün türler</option>
            {Object.entries(journalKindLabels).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </NativeSelect>
          <Button type="submit" variant="outline">Listele</Button>
          {kind && <Link href="/accounting" className="link px-1">Filtreyi kaldır</Link>}
        </form>
        {rows.length === 0 ? (
          <Empty>Bu türde fiş yok.</Empty>
        ) : (
          <Table className="text-[0.9375rem]">
            <TableHeader>
              <TableRow>
                <TableHead>Fiş</TableHead>
                <TableHead>Tarih</TableHead>
                <TableHead>Açıklama</TableHead>
                <TableHead className="num">Tutar (TL)</TableHead>
                <TableHead>İşlemi yapan</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell><Link href={`/accounting/entries/${entry.id}`} className="link font-semibold tabular-nums">{entry.id}</Link></TableCell>
                  <TableCell>{dateTime(entry.occurred_at)}</TableCell>
                  <TableCell className="whitespace-normal sm:min-w-64">{entry.description}</TableCell>
                  <TableCell className="num">{money(entry.total)}</TableCell>
                  <TableCell>{whoLabel(entry.person, entry.actor)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Pager page={page} total={total} hrefFor={(next) => hrefWith("/accounting", { kind, page: next })} />
      </Sheet>
    </>
  );
}
