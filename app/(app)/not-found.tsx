import { Slip } from "@/components/slip";

export default function NotFound() {
  return (
    <Slip>
      <h1 className="text-2xl font-bold">Kayıt bulunamadı</h1>
      <p className="mt-2">
        Demo verisi her gece baştan kurulur; aradığınız kayıt dünden kalmış olabilir. Menüden listeye dönün.
      </p>
    </Slip>
  );
}
