"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { ScrollStrip } from "./scroll-strip";

export type NavItem = { href: string; label: string };

/** Açık sayılan adres. En uzun eşleşen kazanır: /accounting/payouts, /accounting'i de içerir. */
export function activeHref(hrefs: string[], pathname: string): string | undefined {
  return hrefs
    .filter((href) => pathname === href || pathname.startsWith(`${href}/`))
    .sort((a, b) => b.length - a.length)[0];
}

/** Bir bölümün sekmeleri. Telefonda yana kayar, açık olan sekme görünür alana gelir. */
export function Nav({ items, label, className }: { items: NavItem[]; label: string; className?: string }) {
  const active = activeHref(items.map((item) => item.href), usePathname());

  return (
    <nav aria-label={label} className={cn("min-w-0", className)}>
      <ScrollStrip active={active} className="gap-4 text-[0.9375rem] sm:gap-5 sm:text-base">
        {items.map(({ href, label }) => (
          <li key={href} className="shrink-0">
            <Link
              href={href}
              aria-current={href === active ? "page" : undefined}
              className={cn(
                "block border-b-[3px] border-transparent py-2.5 font-medium outline-offset-[-2px] hover:text-primary",
                href === active && "border-primary text-primary",
              )}
            >
              {label}
            </Link>
          </li>
        ))}
      </ScrollStrip>
    </nav>
  );
}
