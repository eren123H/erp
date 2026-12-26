"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

/** Telefonda yana kayan şerit. Seçili öğe (aria-current) değişince görünür alana gelir. */
export function ScrollStrip({ active, className, children }: { active?: string; className?: string; children: React.ReactNode }) {
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const strip = list.current;
    const current = strip?.querySelector<HTMLElement>("[aria-current]");
    if (strip && current) strip.scrollLeft = current.offsetLeft - strip.clientWidth / 2 + current.clientWidth / 2;
  }, [active]);

  return (
    <ul ref={list} className={cn("relative flex overflow-x-auto [scrollbar-width:none]", className)}>
      {children}
    </ul>
  );
}
