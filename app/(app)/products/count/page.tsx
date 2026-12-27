import type { Metadata } from "next";
import Link from "next/link";
import { ImportForm } from "@/components/import-form";
import { PageHeader } from "@/components/page-header";
import { importCounts } from "@/lib/actions/import";
import { requirePermission } from "@/lib/session";
import { isDemo } from "@/lib/settings";

export const metadata: Metadata = { title: "Sayımı dosyadan yükle" };

export default async function ImportCountsPage() {
  await requirePermission("stock.adjust");
  return (
    <>
      <p className="mb-2"><Link href="/products" className="link">Bütün ürünler</Link></p>
      <PageHeader
        title="Sayımı dosyadan yükle"
        description="Listeyi indirin, raftaki adetleri son sütuna yazıp geri yükleyin. Farkı program bulur; boş bıraktığınız ürüne dokunulmaz."
      />
      <p className="mb-5 max-w-[65ch]">
        Kendi dosyanız da olur: barkod ya da stok kodu ile “Sayılan adet” sütunu yeter. Sayım sürerken kargo çıkmamasına dikkat edin.
      </p>
      <ImportForm
        action={importCounts}
        isDemo={await isDemo()}
        sampleLabel="Örnek sayım dosyasını yükle"
        template={{ href: "/products/count/list", label: "Sayım listesini indir" }}
      />
    </>
  );
}
