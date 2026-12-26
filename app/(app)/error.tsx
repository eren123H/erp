"use client";

import { Slip } from "@/components/slip";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <Slip>
      <h1 className="text-2xl font-bold">Ekran açılamadı</h1>
      <p className="mt-2 mb-5">Veritabanına ulaşılamamış olabilir. Birkaç saniye sonra yeniden deneyin.</p>
      <Button onClick={() => retry()}>Yeniden dene</Button>
    </Slip>
  );
}
