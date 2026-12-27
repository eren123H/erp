import type { Metadata } from "next";
import { ChannelFields } from "@/components/channel-fields";
import { ChangeList } from "@/components/change-list";
import { DataTable } from "@/components/data-table";
import { FormDialog } from "@/components/form-dialog";
import { Empty, PageHeader } from "@/components/page-header";
import { Sheet } from "@/components/slip";
import { createChannel, updateChannel } from "@/lib/actions/settings";
import { money, percent } from "@/lib/format";
import { listChannelTerms } from "@/lib/queries/settings";
import { listChanges } from "@/lib/queries/changes";
import { requirePermission } from "@/lib/session";
import { isDemo } from "@/lib/settings";

export const metadata: Metadata = { title: "Kanallar" };

export default async function ChannelsPage() {
  await requirePermission("settings.edit");
  const [channels, demo, changes] = await Promise.all([listChannelTerms(), isDemo(), listChanges("channels")]);
  // Demodaki örnek siparişler hazır kanalları kullanır; veritabanı da değiştirtmez (010).
  const isLocked = (channel: { id: number }) => demo && channel.id <= 3;

  return (
    <>
      <PageHeader
        title="Kanallar"
        description="Satış yaptığınız yerler ve kestikleri pay. Oranı değiştirince yalnızca bundan sonraki siparişler etkilenir."
      >
        <FormDialog action={createChannel} trigger="Kanal ekle" triggerVariant="default" title="Kanal ekle" submit="Kanalı ekle">
          <ChannelFields />
        </FormDialog>
      </PageHeader>

      <Sheet>
        {channels.length === 0 ? (
          <Empty>Henüz kanal yok. Sipariş girebilmek için kendi sitenizi ya da sattığınız pazaryerini ekleyin.</Empty>
        ) : (
          <DataTable
            rows={channels}
            rowKey={(channel) => channel.id}
            columns={[
              {
                title: "Kanal",
                className: "whitespace-normal",
                cell: (channel) => (
                  <>
                    <span className="font-semibold">{channel.name}</span>
                    <span className="block text-sm text-muted-foreground">{channel.is_marketplace ? "Pazaryeri" : "Kendi sitemiz"}</span>
                    <span className="block text-sm tabular-nums sm:hidden">
                      Komisyon {percent(channel.commission_rate)}, kargo {money(channel.shipping_fee)} TL
                    </span>
                  </>
                ),
              },
              { title: "Komisyon", isNumber: true, className: "max-sm:hidden", cell: (channel) => percent(channel.commission_rate) },
              { title: "Kargo (TL)", isNumber: true, className: "max-sm:hidden", cell: (channel) => money(channel.shipping_fee) },
              { title: "Stopaj", isNumber: true, className: "max-sm:hidden", cell: (channel) => percent(channel.withholding_rate) },
              { title: "Hizmet KDV'si", isNumber: true, className: "max-sm:hidden", cell: (channel) => percent(channel.service_vat_rate) },
              {
                title: "",
                className: "text-right",
                cell: (channel) => !isLocked(channel) && (
                  <FormDialog
                    action={updateChannel}
                    trigger="Düzenle"
                    triggerSize="sm"
                    title={`${channel.name}: oranlar`}
                    description="Var olan siparişler kendi oranlarıyla kalır."
                    submit="Kaydet"
                  >
                    <input type="hidden" name="id" value={channel.id} />
                    <ChannelFields channel={channel} />
                  </FormDialog>
                ),
              },
            ]}
          />
        )}
        {demo && <p className="mt-3 text-sm text-muted-foreground">İlk üç kanal demoda sabittir. Oranla oynamak için kendi kanalınızı ekleyin.</p>}
      </Sheet>

      {changes.length > 0 && (
        <Sheet className="mt-5">
          <h2 className="mb-1 font-bold text-primary">Değişiklikler</h2>
          <ChangeList changes={changes} withRecord />
        </Sheet>
      )}
    </>
  );
}
