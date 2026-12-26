import { cn } from "@/lib/utils";

/** Kâğıt fiş: tek bir belgeyi (sipariş, mal kabul, muhasebe fişi) gösteren yüzey. */
export function Slip({ className, ...props }: React.ComponentProps<"article">) {
  return (
    <article
      className={cn("mx-auto w-full max-w-3xl border-t-[6px] border-primary bg-card px-4 py-6 sm:px-9 sm:py-8", className)}
      {...props}
    />
  );
}

/** Liste ekranlarının düz beyaz yüzeyi. */
export function Sheet({ className, ...props }: React.ComponentProps<"section">) {
  return <section className={cn("min-w-0 bg-card px-4 py-4 sm:px-6", className)} {...props} />;
}

export function SlipSection({
  title,
  children,
  className,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("mt-8 min-w-0", className)}>
      <h2 className="mb-1.5 text-[0.9375rem] font-bold text-primary">{title}</h2>
      {children}
    </section>
  );
}

const stampTones = {
  blue: "border-primary text-primary",
  ink: "border-foreground text-foreground",
  quiet: "border-muted-foreground/60 text-muted-foreground",
  red: "border-destructive text-destructive",
};

/** Belgenin durumu, fişe basılmış kaşe gibi. */
export function Stamp({ tone, children }: { tone: keyof typeof stampTones; children: React.ReactNode }) {
  return (
    <span className={cn("inline-block shrink-0 -rotate-3 border-2 px-3 py-0.5 text-lg font-bold", stampTones[tone])}>
      {children}
    </span>
  );
}
