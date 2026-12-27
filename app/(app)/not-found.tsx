import { Slip } from "@/components/slip";
import { isDemo } from "@/lib/settings";

export default async function NotFound() {
  return (
    <Slip>
      <h1 className="text-2xl font-bold">Kayıt bulunamadı</h1>
      <p className="mt-2">
        {(await isDemo()) && "Demo verisi her gece baştan kurulur; aradığınız kayıt dünden kalmış olabilir. "}
        Menüden listeye dönün.
      </p>
    </Slip>
  );
}
