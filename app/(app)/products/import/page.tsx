import type { Metadata } from "next";
import Link from "next/link";
import { ImportForm } from "@/components/import-form";
import { PageHeader } from "@/components/page-header";
import { importProducts } from "@/lib/actions/import";
import { productColumns } from "@/lib/import/products";
import type { FileColumn } from "@/lib/import/preview";
import { requirePermission } from "@/lib/session";
import { isDemo } from "@/lib/settings";

export const metadata: Metadata = { title: "Ürünleri dosyadan yükle" };

const columns: FileColumn[] = Object.values(productColumns);
const titles = (isRequired: boolean) => columns.filter((column) => Boolean(column.required) === isRequired).map((column) => column.title).join(", ");

export default async function ImportProductsPage() {
  await requirePermission("products.edit");
  return (
    <>
      <p className="mb-2"><Link href="/products" className="link">Bütün ürünler</Link></p>
      <PageHeader
        title="Ürünleri dosyadan yükle"
        description="Ürünün her rengi ve bedeni ayrı bir satırdır. Kayıtlı olanlar değişmez, yalnızca eksikleri tamamlanır."
      />
      <dl className="mb-5 grid max-w-[75ch] gap-x-3 gap-y-1 sm:grid-cols-[auto_1fr]">
        <dt className="font-semibold">Zorunlu sütunlar</dt><dd>{titles(true)}</dd>
        <dt className="font-semibold">İsteğe bağlı</dt><dd>{titles(false)}</dd>
        <dt className="font-semibold">Excel’den</dt><dd>Farklı Kaydet, “CSV UTF-8”. Barkod ve Beden sütunu Metin biçiminde olmalı, yoksa Excel barkodun rakamlarını siler, 8-9 bedenini tarihe çevirir.</dd>
      </dl>
      <ImportForm
        action={importProducts}
        isDemo={await isDemo()}
        sampleLabel="Örnek ürün dosyasını yükle"
        template={{ href: "/products/import/template", label: "Doldurulmuş örnek dosyayı indir" }}
      />
    </>
  );
}
