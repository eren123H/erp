/** İndirilen CSV. Baştaki görünmez işaret (BOM) olmazsa Excel Türkçe harfleri bozar. */
export const csvResponse = (name: string, text: string) =>
  new Response(`\ufeff${text}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
