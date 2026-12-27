import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/action-form";
import { ChangeList } from "@/components/change-list";
import { InputField } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { Empty, PageHeader } from "@/components/page-header";
import { ProductFields } from "@/components/product-fields";
import { LimitNote } from "@/components/filters";
import { SizeGrid } from "@/components/size-grid";
import { Sheet } from "@/components/slip";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { addVariant, recordCount, recordDamage, recordOpening, reverseMovement, updateProduct, updateReorderLevel, updateVariantCodes } from "@/lib/actions/stock";
import { dateTime, money, percent, signed } from "@/lib/format";
import { movementLabels, whoLabel } from "@/lib/labels";
import { param, recordId } from "@/lib/params";
import { listChanges } from "@/lib/queries/changes";
import { can, type Viewer } from "@/lib/permissions";
import { getProduct, getVariantCost, listMovements, type Movement, type VariantStock } from "@/lib/queries/products";
import { requireViewer } from "@/lib/session";
import { cn } from "@/lib/utils";

export async function generateMetadata({ params }: PageProps<"/products/[id]">): Promise<Metadata> {
  await requireViewer();
  const product = await getProduct(recordId((await params).id), false);
  return { title: product?.name ?? "Ürün" };
}

export default async function ProductPage({ params, searchParams }: PageProps<"/products/[id]">) {
  const viewer = await requireViewer();
  const product = await getProduct(recordId((await params).id), can(viewer, "waitlist.view"));
  if (!product) notFound();

  const changes = await listChanges("products", product.id);
  const query = await searchParams;
  const requested = Number(param(query, "variant"));
  const variant = product.variants.find(({ id }) => id === requested) ?? product.variants[0];

  return (
    <>
      <p className="mb-2"><Link href="/products" className="link">Bütün ürünler</Link></p>
      <PageHeader
        title={product.name}
        description={`${product.category}. Fiyatı ${money(product.price)} TL, içinde ${percent(product.vat_rate)} KDV var.`}
      >
        {can(viewer, "products.edit") && (
          <>
            <FormDialog action={updateProduct} trigger="Ürünü düzenle" title="Ürünü düzenle" description="Yeni fiyat ve KDV yalnızca bundan sonraki siparişlere uygulanır." submit="Kaydet">
              <input type="hidden" name="id" value={product.id} />
              <ProductFields product={product} />
            </FormDialog>
            <FormDialog action={addVariant} trigger="Varyant ekle" title="Varyant ekle" submit="Varyantı ekle">
              <input type="hidden" name="product_id" value={product.id} />
              <div className="grid gap-4 sm:grid-cols-2">
                <InputField name="color" label="Renk" required maxLength={30} />
                <InputField name="size" label="Beden" required maxLength={15} />
              </div>
              <CodeFields />
              <InputField name="reorder_level" label="Kritik sınır" type="number" min={0} max={10000} defaultValue={3} required />
            </FormDialog>
          </>
        )}
      </PageHeader>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <Sheet>
          <h2 className="font-bold text-primary">Satılabilir adet</h2>
          <p className="mb-4 text-sm text-muted-foreground">Hareketlerini görmek için bir bedene dokunun.</p>
          <SizeGrid productId={product.id} variants={product.variants} selected={variant?.id} />
        </Sheet>
        {variant && <VariantPanel key={variant.id} variant={variant} viewer={viewer} movementId={Number(param(query, "movement"))} />}
      </div>

      {changes.length > 0 && (
        <Sheet className="mt-5">
          <h2 className="mb-1 font-bold text-primary">Değişiklikler</h2>
          <ChangeList changes={changes} />
        </Sheet>
      )}
    </>
  );
}

const CodeFields = ({ variant }: { variant?: VariantStock }) => (
  <div className="grid gap-4 sm:grid-cols-2">
    <InputField name="barcode" label="Barkod (isteğe bağlı)" defaultValue={variant?.barcode ?? ""} maxLength={60} />
    <InputField name="sku" label="Stok kodu (isteğe bağlı)" defaultValue={variant?.sku ?? ""} maxLength={40} />
  </div>
);

/** movementId: İz ekranından ya da fişten gelindiyse işaretlenecek hareket. */
async function VariantPanel({ variant, viewer, movementId }: { variant: VariantStock; viewer: Viewer; movementId: number }) {
  const showCost = can(viewer, "cost.view");
  const canAdjust = can(viewer, "stock.adjust");
  const [movements, cost] = await Promise.all([
    listMovements(variant.id, can(viewer, "purchasing.view")),
    showCost ? getVariantCost(variant.id) : undefined,
  ]);
  // Geri alınan açılış sayılmaz: doğrusu yeniden girilebilsin.
  const hasMovement = movements.some((movement) => movement.is_active);
  const variantId = <input type="hidden" name="variant_id" value={variant.id} />;

  return (
    <Sheet>
      <h2 className="text-xl font-bold">{variant.color}, {variant.size}</h2>
      <p className="text-sm text-muted-foreground tabular-nums">
        {variant.barcode ? `Barkod ${variant.barcode}` : "Barkod yok"}{variant.sku && `, stok kodu ${variant.sku}`}
      </p>
      <dl className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(6.5rem,1fr))] gap-x-4 gap-y-3 tabular-nums">
        <Fact label="Eldeki" value={variant.on_hand} />
        <Fact label="Ayrılan" value={variant.reserved} />
        <Fact label="Satılabilir" value={variant.available} />
        {cost && (
          <>
            <Fact label="Ortalama maliyet" value={cost.average_cost ? money(cost.average_cost) : "Yok"} />
            <Fact label="Stok değeri" value={money(cost.stock_value)} />
          </>
        )}
      </dl>
      {variant.available < 0 && (
        <p className="mt-3 border-l-4 border-destructive pl-3">
          Onaylı siparişlere ayrılan, eldekinden fazla. Siparişlerden birini iptal edin ya da mal kabul yapın.
        </p>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        {canAdjust && hasMovement && (
          <>
            <FormDialog action={recordCount} trigger="Sayım gir" title={`Sayım: ${variant.color}, ${variant.size}`} description={`Programda ${variant.on_hand} adet görünüyor. Rafta kaç tane saydınız? Farkı program hesaplar.`} submit="Sayımı kaydet">
              {variantId}
              <InputField name="counted" label="Raftaki adet" type="number" inputMode="numeric" min={0} max={100000} required autoFocus />
              <InputField name="note" label="Not (isteğe bağlı)" maxLength={200} />
            </FormDialog>
            {variant.on_hand > 0 && (
              <FormDialog action={recordDamage} trigger="Hasar yaz" title={`Hasar: ${variant.color}, ${variant.size}`} description="Satılamayacak ürünü stoktan düşer." submit="Hasarı yaz">
                {variantId}
                <InputField name="quantity" label="Hasarlı adet" type="number" inputMode="numeric" min={1} max={variant.on_hand} defaultValue={1} required />
                <InputField name="note" label="Ne oldu? (isteğe bağlı)" maxLength={200} />
              </FormDialog>
            )}
          </>
        )}
        {can(viewer, "products.edit") && (
          <>
            {!hasMovement && (
              <FormDialog action={recordOpening} trigger="Açılış stoku gir" triggerVariant="default" title={`Açılış stoku: ${variant.color}, ${variant.size}`} description="ERP’ye geçerken rafta zaten duran ürünler için. Sonradan gelenler mal kabulle girer." submit="Açılışı kaydet">
                {variantId}
                <InputField name="quantity" label="Adet" type="number" inputMode="numeric" min={1} max={100000} required />
                <InputField name="unit_cost" label="Birim maliyet (TL, KDV hariç)" inputMode="decimal" placeholder="1.100,00" required />
              </FormDialog>
            )}
            <FormDialog action={updateVariantCodes} trigger="Barkod" triggerVariant="ghost" title={`Barkod: ${variant.color}, ${variant.size}`} description="Dosyadan yüklenen sayım ve ürünler bu kodlarla eşleşir." submit="Kaydet">
              {variantId}
              <CodeFields variant={variant} />
            </FormDialog>
            <FormDialog action={updateReorderLevel} trigger={`Kritik sınır: ${variant.reorder_level}`} triggerVariant="ghost" title="Kritik sınırı değiştir" description="Satılabilir adet bu sayıya inince ürün “azaldı” görünür ve sipariş önerilir." submit="Kaydet">
              {variantId}
              <InputField name="reorder_level" label="Kritik sınır" type="number" min={0} max={10000} defaultValue={variant.reorder_level} required />
            </FormDialog>
          </>
        )}
      </div>

      <h3 className="mt-6 mb-1 font-bold text-primary">Stok hareketleri</h3>
      {movements.length === 0 ? (
        <Empty>Bu varyanta henüz mal girmedi.</Empty>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tarih</TableHead>
              <TableHead>Hareket</TableHead>
              <TableHead className="num">Adet</TableHead>
              <TableHead className="num">Eldeki</TableHead>
              {canAdjust && <TableHead className="px-0"><span className="sr-only">İşlem</span></TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {movements.map((movement) => (
              <TableRow key={movement.id} id={`m-${movement.id}`} className={cn("scroll-mt-4", movement.id === movementId && "bg-label/35 hover:bg-label/35")}>
                <TableCell>{dateTime(movement.occurred_at)}</TableCell>
                <TableCell className="whitespace-normal"><MovementSource movement={movement} /></TableCell>
                <TableCell className="num font-semibold">{signed(movement.quantity)}</TableCell>
                <TableCell className="num">{movement.on_hand_after}</TableCell>
                {canAdjust && (
                  <TableCell className="px-0 text-right">
                    {movement.is_reversible && (movement.type !== "opening" || can(viewer, "products.edit")) && (
                      <ActionButton action={reverseMovement} fields={{ id: movement.id }} variant="link" size="sm" className="px-0" title="Kaydı silmez, tersini yazar">
                        Geri al
                      </ActionButton>
                    )}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <LimitNote rows={movements} />
    </Sheet>
  );
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-xl font-bold">{value}</dd>
    </div>
  );
}

function MovementSource({ movement }: { movement: Movement }) {
  return (
    <>
      {movementLabels[movement.type]}
      {movement.sales_order_id && (
        <>, <Link className="link" href={`/orders/${movement.sales_order_id}`}>sipariş {movement.sales_order_id}</Link></>
      )}
      {movement.purchase_order_id && (
        <>, <Link className="link" href={`/purchasing/${movement.purchase_order_id}`}>satın alma {movement.purchase_order_id}</Link></>
      )}
      <span className="block text-muted-foreground">
        {[movement.note, movement.reversed_by && `${movement.reversed_by} numaralı kayıtla geri alındı`, whoLabel(movement.person, movement.actor)].filter(Boolean).join(", ")}
      </span>
    </>
  );
}
