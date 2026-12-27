import { timingSafeEqual } from "node:crypto";
import { call } from "@/lib/db";

export const maxDuration = 120;

/**
 * Vercel her gece çağırır ve CRON_SECRET'ı başlıkta yollar. Anahtarsız istek reddedilir.
 * Vercel başarısız çağrıyı tekrarlamaz, bu yüzden burada beş kez denenir: o an işlem yapan biriyle
 * kilitlenmiş ya da Neon henüz uyanmamış olabilir. Sıfırlama tek işlemdir, tekrarı zararsızdır.
 * Zamanlama vercel.json'da ortak olduğu için gerçek bir kurulumda da çağrılır; orada hiçbir şey yapmaz.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (!secret || given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return Response.json({ error: "Yetkisiz" }, { status: 401 });
  }
  for (let attempt = 1; ; attempt++) {
    try {
      if (!(await call<boolean>("is_demo", []))) return Response.json({ ok: true, skipped: "demo değil" });
      await call("reset_demo", []);
      return Response.json({ ok: true, attempt });
    } catch (error) {
      if (attempt === 5) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}
