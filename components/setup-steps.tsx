import { Check } from "lucide-react";
import Link from "next/link";
import { can, type Permission, type Viewer } from "@/lib/permissions";
import type { Setup } from "@/lib/queries/settings";

/** Boş kurulumda sırayla yapılacaklar. Biten adım işaretlenir, yetkisi olmayana bağlantı verilmez. */
export function SetupSteps({ setup, viewer }: { setup: Setup; viewer: Viewer }) {
  const steps: { done: boolean; title: string; text: string; href: string; permission: Permission }[] = [
    { done: setup.has_channel, title: "Kanalınızı ekleyin", text: "Kendi siteniz ya da sattığınız pazaryeri, kestiği komisyon ve kargoyla.", href: "/settings", permission: "settings.edit" },
    { done: setup.has_product, title: "Ürünlerinizi yükleyin", text: "Tek dosyayla ürünler, barkodlar ve raftaki adetler. İsterseniz tek tek de eklenir.", href: "/products/import", permission: "products.edit" },
    { done: setup.has_order, title: "İlk siparişi girin", text: "Satıldığı fiyatla. Kargolayınca stok düşer, kâr hesaplanır.", href: "/orders/new", permission: "orders.edit" },
  ];
  return (
    <ol>
      {steps.map((step, index) => (
        <li key={step.href} className="flex gap-4 border-b py-4 last:border-0">
          <span aria-hidden="true" className={`grid size-8 shrink-0 place-items-center border-2 font-bold tabular-nums ${step.done ? "border-primary bg-primary text-primary-foreground" : "border-foreground"}`}>
            {step.done ? <Check className="size-4" /> : index + 1}
          </span>
          <div>
            <h2 className="font-bold">
              {step.done || !can(viewer, step.permission) ? step.title : <Link href={step.href} className="link">{step.title}</Link>}
              {step.done && <span className="font-normal text-muted-foreground"> (tamam)</span>}
            </h2>
            <p className="text-muted-foreground">{step.text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
