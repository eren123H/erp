import type { Metadata } from "next";
import { Figtree } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

const figtree = Figtree({ variable: "--font-figtree", subsets: ["latin", "latin-ext"] });

export const metadata: Metadata = {
  title: { default: "Dokuzuncu Kulvar ERP", template: "%s | Dokuzuncu Kulvar" },
  description:
    "Spor giyim ve ayakkabı satan bir e-ticaret firması için ERP demosu. Bir siparişin stokta, muhasebede ve kârda neyi değiştirdiğini tek ekranda gösterir.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="tr" className={`${figtree.variable} antialiased`}>
      <body className="min-h-dvh">
        {children}
        <Toaster />
      </body>
    </html>
  );
}
