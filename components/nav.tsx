"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { ScrollStrip } from "./scroll-strip";

export type NavItem = { href: string; label: string };

/** Üst menü. Telefonda yana kayar, açık olan sekme görünür alana gelir. */
export function Nav({ items, label, className }: { items: NavItem[]; label: string; className?: string }) {
  const pathname = usePathname();
  // En uzun eşleşen adres açık sayılır: /accounting/payouts, /accounting'i de içerir.
  const active = items
    .filter(({ href }) => pathname === href || pathname.startsWith(`${href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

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
