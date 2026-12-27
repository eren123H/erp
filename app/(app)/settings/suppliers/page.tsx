import type { Metadata } from "next";
import { DataTable } from "@/components/data-table";
import { InputField } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { Empty, PageHeader } from "@/components/page-header";
import { Sheet } from "@/components/slip";
import { createSupplier, updateSupplier } from "@/lib/actions/settings";
import { listSuppliers } from "@/lib/queries/purchasing";
import { requirePermission } from "@/lib/session";

export const metadata: Metadata = { title: "Tedarikçiler" };

const nameField = (value?: string) => (
  <InputField name="name" label="Tedarikçi adı" defaultValue={value} required minLength={2} maxLength={60} />
);

export default async function SuppliersPage() {
  await requirePermission("settings.edit");
  const suppliers = await listSuppliers();

  return (
    <>
      <PageHeader title="Tedarikçiler" description="Ürün aldığınız firmalar. Satın alma siparişi verirken buradan seçilir.">
        <FormDialog action={createSupplier} trigger="Tedarikçi ekle" triggerVariant="default" title="Tedarikçi ekle" submit="Tedarikçiyi ekle">
          {nameField()}
        </FormDialog>
      </PageHeader>

      <Sheet className="max-w-2xl">
        {suppliers.length === 0 ? (
          <Empty>Henüz tedarikçi yok.</Empty>
        ) : (
          <DataTable
            rows={suppliers}
            rowKey={(supplier) => supplier.id}
            columns={[
              { title: "Tedarikçi", className: "whitespace-normal font-semibold", cell: (supplier) => supplier.name },
              {
                title: "",
                className: "text-right",
                cell: (supplier) => (
                  <FormDialog action={updateSupplier} trigger="Düzenle" triggerSize="sm" title="Tedarikçiyi düzenle" submit="Kaydet">
                    <input type="hidden" name="id" value={supplier.id} />
                    {nameField(supplier.name)}
                  </FormDialog>
                ),
              },
            ]}
          />
        )}
      </Sheet>
    </>
  );
}
