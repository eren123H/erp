"use client";

import {
  BookOpenText, ChartNoAxesColumn, Hourglass, KeyRound, LayoutDashboard, LogOut, PackageCheck, Shirt, SlidersHorizontal, Truck, UserRound, type LucideIcon,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader,
  SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarTrigger, useSidebar,
} from "@/components/ui/sidebar";
import icon from "@/app/icon.svg";
import { signOut } from "@/lib/actions/session";
import { viewerLabel } from "@/lib/labels";
import { can, type Permission, type Viewer } from "@/lib/permissions";
import { activeHref } from "./nav";

type Item = { href: string; label: string; icon: LucideIcon; permission?: Permission; badge?: keyof Badges };

/** Menüde sayısı görünen işler. */
export type Badges = { orders: number; waitlist: number };

const groups: { label?: string; items: Item[] }[] = [
  { items: [{ href: "/dashboard", label: "Panel", icon: LayoutDashboard }] },
  {
    label: "Satış",
    items: [
      { href: "/orders", label: "Siparişler", icon: PackageCheck, badge: "orders" },
      { href: "/waitlist", label: "Bekleyenler", icon: Hourglass, permission: "waitlist.view", badge: "waitlist" },
    ],
  },
  {
    label: "Depo",
    items: [
      { href: "/products", label: "Ürünler", icon: Shirt },
      { href: "/purchasing", label: "Satın alma", icon: Truck, permission: "purchasing.view" },
    ],
  },
  {
    label: "Sonuç",
    items: [
      { href: "/accounting", label: "Muhasebe", icon: BookOpenText, permission: "accounting.view" },
      { href: "/reports", label: "Raporlar", icon: ChartNoAxesColumn },
    ],
  },
  { items: [{ href: "/settings", label: "Ayarlar", icon: SlidersHorizontal, permission: "settings.edit" }] },
];

// Telefonda parmakla basılacak kadar yüksek, bilgisayarda daha sıkı.
const itemClass = "h-11 text-base font-medium md:h-9 md:text-[0.9375rem]";

/** Yan menü. Telefonda çekmece olarak açılır, bilgisayarda simgelere daralır. */
export function AppSidebar({ viewer, badges }: { viewer: Viewer; badges: Badges }) {
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  const visible = groups
    .map((group) => ({ ...group, items: group.items.filter((item) => !item.permission || can(viewer, item.permission)) }))
    .filter((group) => group.items.length > 0);
  const active = activeHref(visible.flatMap((group) => group.items.map((item) => item.href)), pathname);
  const close = () => setOpenMobile(false);

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="flex-row items-center justify-between py-3">
        <Link href="/dashboard" onClick={close} className="flex min-w-0 items-center gap-2.5 px-1 group-data-[collapsible=icon]:hidden">
          <Image src={icon} alt="" unoptimized className="size-7 shrink-0" />
          <span className="truncate text-base font-extrabold">Dokuzuncu Kulvar</span>
        </Link>
        <SidebarTrigger className="max-md:hidden" />
      </SidebarHeader>

      <SidebarContent>
        <nav aria-label="Ana menü">
          {visible.map((group) => (
            <SidebarGroup key={group.items[0].href} className="py-1.5">
              {group.label && <SidebarGroupLabel className="h-7 text-[0.8125rem] text-muted-foreground">{group.label}</SidebarGroupLabel>}
              <SidebarGroupContent>
                <SidebarMenu>
                  {group.items.map(({ href, label, icon: Icon, badge }) => {
                    const count = badge ? badges[badge] : 0;
                    return (
                      <SidebarMenuItem key={href}>
                        <SidebarMenuButton asChild isActive={href === active} tooltip={count ? `${label}: ${count} iş` : label} className={itemClass}>
                          <Link href={href} onClick={close} aria-current={href === active ? "page" : undefined}>
                            <Icon aria-hidden="true" />
                            <span>
                              {label}
                              {count > 0 && <span className="sr-only">, sizi bekleyen {count} iş</span>}
                            </span>
                          </Link>
                        </SidebarMenuButton>
                        {count > 0 && (
                          <SidebarMenuBadge aria-hidden="true" className="top-1/2! right-2 -translate-y-1/2 rounded-sm bg-label font-bold text-foreground!">
                            {count}
                          </SidebarMenuBadge>
                        )}
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ))}
        </nav>
      </SidebarContent>

      <SidebarFooter className="border-t">
        {viewer.isDemo ? (
          <form action={signOut}>
            <SidebarMenuButton type="submit" tooltip={`Rol: ${viewerLabel(viewer)}. Değiştir`} className={itemClass}>
              <UserRound aria-hidden="true" />
              <span className="flex flex-1 items-center justify-between gap-2">
                <span>Rol: <strong>{viewerLabel(viewer)}</strong></span>
                <span className="link">Değiştir</span>
              </span>
            </SidebarMenuButton>
          </form>
        ) : (
          <>
            <p className="truncate px-2 pt-1 font-bold group-data-[collapsible=icon]:hidden">{viewerLabel(viewer)}</p>
            <SidebarMenuButton asChild tooltip={`${viewerLabel(viewer)}: şifremi değiştir`} className={itemClass}>
              <Link href="/password" onClick={close}><KeyRound aria-hidden="true" /><span>Şifremi değiştir</span></Link>
            </SidebarMenuButton>
            <form action={signOut}>
              <SidebarMenuButton type="submit" tooltip="Çıkış" className={itemClass}><LogOut aria-hidden="true" /><span>Çıkış</span></SidebarMenuButton>
            </form>
          </>
        )}
      </SidebarFooter>
    </Sidebar>
  );
}
