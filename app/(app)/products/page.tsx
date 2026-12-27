import type { Metadata } from "next";
import Link from "next/link";
import { FormDialog } from "@/components/form-dialog";
import { Empty, PageHeader } from "@/components/page-header";
import { ProductFields } from "@/components/product-fields";
import { InputField } from "@/components/field";
import { Sheet } from "@/components/slip";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createProduct } from "@/lib/actions/stock";
import { money, percent } from "@/lib/format";
import { param } from "@/lib/params";
import { can } from "@/lib/permissions";
import { listProducts } from "@/lib/queries/products";
import { requireViewer } from "@/lib/session";

export const metadata: Metadata = { title: "Ürünler" };

export default async function ProductsPage({ searchParams }: PageProps<"/products">) {
  const viewer = await requireViewer();
  const params = await searchParams;
  const search = param(params, "q").trim();
  const category = param(params, "category");
  const lowOnly = param(params, "low") === "1";

  const all = await listProducts();
  const categories = [...new Set(all.map((product) => product.category))];
  const products = all
    .filter((product) => product.name.toLocaleLowerCase("tr").includes(search.toLocaleLowerCase("tr")))
    .filter((product) => !category || product.category === category)
    .map((product) => ({
      ...product,
      available: product.variants.reduce((sum, variant) => sum + variant.available, 0),
      low: product.variants.filter((variant) => variant.available <= variant.reorder_level),
    }))
    .filter((product) => !lowOnly || product.low.length > 0);
  const isFiltered = Boolean(search || category || lowOnly);

  return (
    <>
      <PageHeader title="Ürünler" description="Satılabilir adet, eldekinden onaylı siparişlere ayrılanlar düşülünce kalandır.">
        {can(viewer, "stock.adjust") && <Button asChild variant="outline"><Link href="/products/count">Sayım yükle</Link></Button>}
        {can(viewer, "products.edit") && <Button asChild variant="outline"><Link href="/products/import">Dosyadan yükle</Link></Button>}
        {can(viewer, "products.edit") && (
          <FormDialog
            action={createProduct}
            trigger="Ürün ekle"
            triggerVariant="default"
            title="Ürün ekle"
            description="Yazdığınız her renk ve beden için ayrı bir varyant açılır."
            submit="Ürünü ekle"
          >
            <ProductFields />
            <div className="grid gap-4 sm:grid-cols-2">
              <InputField name="colors" label="Renkler" placeholder="Siyah, Beyaz" required maxLength={200} />
              <InputField name="sizes" label="Bedenler" placeholder="40, 41, 42" required maxLength={200} />
            </div>
            <InputField name="reorder_level" label="Kritik sınır" hint="Satılabilir adet buna inince “azaldı” görünür." type="number" min={0} max={10000} defaultValue={3} required />
          </FormDialog>
        )}
      </PageHeader>

      <Sheet>
        {/* Filtre değişince form baştan kurulur; kutularda eski seçim kalmaz. */}
        <form key={`${search}|${category}|${lowOnly}`} className="mb-3 flex flex-wrap items-center gap-2">
          <Input name="q" type="search" defaultValue={search} placeholder="Ürün ara" aria-label="Ürün ara" className="w-full sm:w-56" />
          <NativeSelect name="category" defaultValue={category} aria-label="Kategori">
            <option value="">Bütün kategoriler</option>
            {categories.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </NativeSelect>
          <label className="flex items-center gap-2 px-1 py-1.5">
            <input type="checkbox" name="low" value="1" defaultChecked={lowOnly} className="size-4 accent-primary" />
            Yalnızca azalanlar
          </label>
          <Button type="submit" variant="outline">Listele</Button>
          {isFiltered && <Link href="/products" className="link px-1">Filtreyi kaldır</Link>}
        </form>

        {products.length === 0 ? (
          <Empty>{isFiltered ? "Bu filtreye uyan ürün yok." : can(viewer, "products.edit") ? "Henüz ürün yok. Tek tek ekleyin ya da hepsini dosyadan yükleyin." : "Henüz ürün yok. Ürünleri Yönetici ekler."}</Empty>
        ) : (
          <Table className="text-[0.9375rem]">
            <TableHeader>
              <TableRow>
                <TableHead>Ürün</TableHead>
                <TableHead className="max-sm:hidden">Kategori</TableHead>
                <TableHead className="num max-sm:hidden">Fiyat (KDV dahil)</TableHead>
                <TableHead className="num max-sm:hidden">KDV</TableHead>
                <TableHead className="num">Satılabilir</TableHead>
                <TableHead>Azalan ve bitenler</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {products.map((product) => (
                <TableRow key={product.id}>
                  <TableCell className="whitespace-normal">
                    <Link href={`/products/${product.id}`} className="link font-semibold">{product.name}</Link>
                  </TableCell>
                  <TableCell className="max-sm:hidden">{product.category}</TableCell>
                  <TableCell className="num max-sm:hidden">{money(product.price)}</TableCell>
                  <TableCell className="num max-sm:hidden">{percent(product.vat_rate)}</TableCell>
                  <TableCell className="num font-semibold">{product.available}</TableCell>
                  <TableCell className="whitespace-normal">
                    <ul className="flex flex-wrap gap-1">
                      {product.low.map((variant) => (
                        <li key={variant.id}>
                          <Link
                            href={`/products/${product.id}?variant=${variant.id}`}
                            className={`block px-1.5 text-sm whitespace-nowrap ${variant.available <= 0 ? "bg-foreground text-card" : "bg-label"}`}
                          >
                            {variant.color} {variant.size}: {variant.available}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Sheet>
    </>
  );
}
