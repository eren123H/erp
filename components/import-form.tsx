"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { InputField } from "./field";
import { Sheet } from "./slip";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { ImportResult, Preview, PreviewRow, RowStatus } from "@/lib/import/preview";
import { cn } from "@/lib/utils";

const statusLabels: Record<RowStatus, string> = { error: "Hatalı", new: "Yeni", change: "İşlenecek", same: "Değişmez" };
const statusOrder: RowStatus[] = ["error", "new", "change", "same"];
const maxVisible = 200;

/**
 * Dosya seçilir seçilmez önizleme gelir; "Kaydet"e basılınca aynı dosya bir kez daha, onayla birlikte gider.
 * Demoda dosya seçilmez, sunucu örnek dosyayı okur.
 */
export function ImportForm({ action, isDemo, sampleLabel, template }: {
  action: (previous: ImportResult | null, form: FormData) => Promise<ImportResult>;
  isDemo: boolean;
  sampleLabel: string;
  template: { href: string; label: string };
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");

  function send(source: File | null, seen?: string) {
    startTransition(async () => {
      const form = new FormData();
      if (source) form.set("file", source);
      if (seen) form.set("seen", seen);
      let result: ImportResult;
      try {
        result = await action(null, form);
      } catch {
        setError("Sunucuya ulaşılamadı. Sayfayı yenileyip tekrar deneyin.");
        return;
      }
      setError(result.ok ? "" : result.message);
      if (result.preview) setPreview(result.preview);
      else if (result.ok) {
        toast.success(result.message);
        if (result.href) router.push(result.href);
      }
    });
  }

  async function choose(chosen: File) {
    if (pending) return;
    setPreview(null);
    if (chosen.size > 900_000) {
      setError("Dosya çok büyük. En fazla 2.000 satırlık parçalar halinde yükleyin.");
      return;
    }
    // Kopyası tutulur: kullanıcı dosyayı Excel'de açıp değiştirse de onayladığı, önizlemede gördüğüdür.
    const copy = new File([await chosen.arrayBuffer()], "yukleme.csv");
    setFile(copy);
    send(copy);
  }

  const counts = statusOrder.map((status) => ({ status, count: preview?.rows.filter((row) => row.status === status).length ?? 0 }));
  const hasError = counts[0].count > 0;
  const toSave = counts[1].count + counts[2].count;
  const warnings = preview?.rows.filter((row) => row.isWarning).length ?? 0;
  const summary = preview && [
    `${preview.rows.length} satır: ${counts.filter((item) => item.count > 0).map((item) => `${item.count} ${statusLabels[item.status].toLocaleLowerCase("tr")}`).join(", ")}`,
    warnings > 0 && `${warnings} satıra dikkat edin`,
  ].filter(Boolean).join(". ");
  // Hatalılar en üstte, sonra uyarılılar, sonra kaydedilecekler; değişmeyenler altta kalır.
  const rank = (row: PreviewRow) => (row.isWarning ? 0.5 : statusOrder.indexOf(row.status));
  const rows = [...(preview?.rows ?? [])].sort((a, b) => rank(a) - rank(b));

  return (
    <>
      <Sheet className="grid gap-4 py-5">
        {isDemo ? (
          <div>
            <p className="mb-3 max-w-[65ch]">Demo herkese açık olduğu için buraya dosya yüklenmez. Aynı adımları örnek dosyayla deneyebilirsiniz.</p>
            <Button type="button" onClick={() => send(null)} disabled={pending}>{sampleLabel}</Button>
          </div>
        ) : (
          <InputField
            label="CSV dosyası"
            type="file"
            accept=".csv,.txt,text/csv"
            className="max-w-md file:mr-2 file:text-primary"
            // Aynı ad yeniden seçilince de haber gelsin diye kutu boşaltılır.
            onClick={(event) => { event.currentTarget.value = ""; }}
            onChange={(event) => { const chosen = event.target.files?.[0]; if (chosen) void choose(chosen); }}
          />
        )}
        <p><a href={template.href} download className="link">{template.label}</a></p>
      </Sheet>

      <div aria-live="polite">
        {pending && !preview && <p className="mt-4">Dosya okunuyor…</p>}
        {summary && <p className="sr-only">Önizleme hazır. {summary}</p>}
        {error && <p role="alert" className="mt-4 border-l-4 border-destructive bg-card py-2 pl-3 font-medium text-destructive">{error}</p>}
      </div>

      {preview && (
        <Sheet className="mt-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <div>
              <h2 className="text-lg font-bold">Önizleme, henüz kaydedilmedi</h2>
              <p className="tabular-nums">{summary}</p>
              {preview.ignored.length > 0 && (
                <p className="text-sm text-muted-foreground">Okunmayan sütunlar: {preview.ignored.join(", ")}</p>
              )}
            </div>
            {hasError ? (
              <p className="max-w-[36ch] font-medium text-destructive">Hatalı satırları dosyada düzeltip yeniden seçin. O zamana kadar hiçbir satır kaydedilmez.</p>
            ) : toSave > 0 ? (
              <Button type="button" size="lg" onClick={() => send(file, preview.seen)} disabled={pending} aria-busy={pending}>
                {pending ? "Kaydediliyor…" : `${toSave} satırı kaydet`}
              </Button>
            ) : (
              <p className="text-muted-foreground">Kaydedilecek yeni bir şey yok.</p>
            )}
          </div>

          <Table className="text-[0.9375rem]">
            <TableHeader>
              <TableRow>
                <TableHead className="num">Satır</TableHead>
                {preview.columns.map((column) => (
                  <TableHead key={column.title} className={cn(column.isNumber && "num", column.isExtra && "max-sm:hidden")}>{column.title}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.slice(0, maxVisible).map((row) => (
                <TableRow key={row.line} className="align-top">
                  <TableCell className="num text-muted-foreground">{row.line}</TableCell>
                  {row.cells.map((cell, index) => (
                    <TableCell key={index} className={cn(preview.columns[index].isNumber ? "num" : index === 0 ? "whitespace-normal" : "whitespace-pre-line", index === 0 && "sm:min-w-44", preview.columns[index].isExtra && "max-sm:hidden")}>
                      {index === 0 ? (
                        <>
                          <span className="font-semibold">{cell || "(boş)"}</span>
                          <span className={cn("block text-sm", row.status === "error" ? "font-medium text-destructive" : row.isWarning ? "font-medium" : "text-muted-foreground")}>
                            {statusLabels[row.status]}{row.note && `: ${row.note}`}
                          </span>
                        </>
                      ) : cell}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {rows.length > maxVisible && (
            <p className="mt-3 text-sm text-muted-foreground">
              İlk {maxVisible} satır gösteriliyor. Kaydederken {rows.length} satırın hepsi işlenir.
            </p>
          )}
        </Sheet>
      )}
    </>
  );
}
