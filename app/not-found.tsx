import Link from "next/link";
import { Slip } from "@/components/slip";

export default function NotFound() {
  return (
    <main className="px-3 py-8 sm:py-16">
      <Slip>
        <h1 className="text-2xl font-bold">Böyle bir sayfa yok</h1>
        <p className="mt-2">Adres yanlış yazılmış olabilir. <Link href="/" className="link">Başa dön</Link></p>
      </Slip>
    </main>
  );
}
