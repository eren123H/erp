import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/action-form";
import { InputField, SelectField } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { Empty, PageHeader } from "@/components/page-header";
import { Sheet } from "@/components/slip";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { addWaitlistEntry, cancelWaitlistEntry, convertWaitlistEntry, notifyWaitlistEntry } from "@/lib/actions/sales";
import { date } from "@/lib/format";
import { can } from "@/lib/permissions";
import { listVariantOptions } from "@/lib/queries/products";
import { listClosedWaitlist, listWaitlist, type WaitlistRow } from "@/lib/queries/sales";
import { requirePermission } from "@/lib/session";

export const metadata: Metadata = { title: "Bekleyenler" };

export default async function WaitlistPage() {
  const viewer = await requirePermission("waitlist.view");
  const canEdit = can(viewer, "waitlist.edit");
  const [rows, closed, variants] = await Promise.all([
    listWaitlist(),
    listClosedWaitlist(),
    canEdit ? listVariantOptions() : [],
  ]);
  const ready = rows.filter((row) => row.is_ready);
  const notified = rows.filter((row) => row.status === "notified");
  const waiting = rows.filter((row) => row.status === "waiting" && !row.is_ready);

  return (
    <>
      <PageHeader title="Bekleyenler" description="Stokta olmayan ürünü isteyen müşteriler. Ürün gelince ilk sıra en eski bekleyenindir.">
        {canEdit && (
          <FormDialog
            action={addWaitlistEntry}
            trigger="Bekleyen ekle"
            triggerVariant="default"
            title="Bekleyen ekle"
            description="Yalnızca satılabilir adedi yetmeyen ürünler için. Stokta varsa doğrudan sipariş girin."
            submit="Listeye ekle"
          >
            <SelectField name="variant_id" label="Ürün" required defaultValue="">
              <option value="" disabled>Ürün seçin</option>
              {variants.map((variant) => (
                <option key={variant.id} value={variant.id}>
                  {variant.product}, {variant.label} (satılabilir {variant.available})
                </option>
              ))}
            </SelectField>
            <div className="grid gap-4 sm:grid-cols-2">
              <InputField name="customer_name" label="Müşteri adı" required minLength={2} maxLength={60} />
              <InputField name="customer_city" label="Şehir" required minLength={2} maxLength={40} />
            </div>
            <InputField name="quantity" label="Adet" type="number" inputMode="numeric" min={1} max={100} defaultValue={1} required />
          </FormDialog>
        )}
      </PageHeader>

      <div className="grid gap-5">
        <Sheet className="border-t-[6px] border-label">
          <h2 className="mb-1 text-lg font-bold">Stoku geldi, haber verilecek ({ready.length})</h2>
          {ready.length === 0 ? (
            <p className="py-3 text-muted-foreground">Şu an haber verilecek kimse yok. Beklenen ürün için mal kabul yapılınca burada sıralanır.</p>
          ) : (
            <WaitlistItems rows={ready} canEdit={canEdit} />
          )}
        </Sheet>
        {notified.length > 0 && (
          <Sheet>
            <h2 className="mb-1 text-lg font-bold">Haber verildi, cevap bekleniyor ({notified.length})</h2>
            <WaitlistItems rows={notified} canEdit={canEdit} />
          </Sheet>
        )}
        <Sheet>
          <h2 className="mb-1 text-lg font-bold">Ürünün gelmesini bekliyor ({waiting.length})</h2>
          {waiting.length === 0 ? <Empty>Ürün bekleyen müşteri yok.</Empty> : <WaitlistItems rows={waiting} canEdit={canEdit} />}
        </Sheet>
        {closed.length > 0 && (
          <Sheet>
            <h2 className="mb-1 text-lg font-bold">Son kapananlar</h2>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Müşteri</TableHead>
                  <TableHead>Ürün</TableHead>
                  <TableHead>Sonuç</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {closed.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>{row.customer}, {row.city}</TableCell>
                    <TableCell className="whitespace-normal">{row.quantity} × {row.label}</TableCell>
                    <TableCell>
                      {row.sales_order_id ? (
                        <>Siparişe döndü, <Link className="link" href={`/orders/${row.sales_order_id}`}>{row.sales_order_id}</Link></>
                      ) : (
                        "Vazgeçti"
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Sheet>
        )}
      </div>
    </>
  );
}

function WaitlistItems({ rows, canEdit }: { rows: WaitlistRow[]; canEdit: boolean }) {
  return (
    <ol>
      {rows.map((row) => (
        <li key={row.id} className="flex flex-wrap items-center justify-between gap-x-8 gap-y-2.5 border-b py-3 last:border-0">
          <div className="min-w-0 flex-1 basis-72">
            <p>
              <strong>{row.customer}</strong>, {row.city}: {row.quantity} ×{" "}
              <Link className="link" href={`/products/${row.product_id}?variant=${row.variant_id}`}>{row.label}</Link>
            </p>
            <p className="text-sm text-muted-foreground">
              {row.waiting_days === 0 ? "Bugün eklendi" : `${row.waiting_days} gündür bekliyor (${date(row.created_at)})`}, satılabilir {Math.max(row.available, 0)} adet
            </p>
            {row.available > 0 && !row.is_covered && (
              <p className="text-sm font-semibold text-destructive">
                {row.available < row.quantity ? "Gelen adet bu kişinin isteğine yetmiyor" : "Önündekiler alırsa bu kişiye yetmeyebilir"}
              </p>
            )}
          </div>
          {canEdit && (
            <div className="flex flex-wrap gap-1.5">
              {row.is_ready && <ActionButton action={notifyWaitlistEntry} fields={{ id: row.id }} size="sm">Haber verildi</ActionButton>}
              {row.available >= row.quantity && (
                <ActionButton action={convertWaitlistEntry} fields={{ id: row.id }} size="sm" variant="outline">Siparişe çevir</ActionButton>
              )}
              <ActionButton action={cancelWaitlistEntry} fields={{ id: row.id }} size="sm" variant="ghost">Vazgeçti</ActionButton>
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}
