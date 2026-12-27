"use client";

import ErrorPage from "./(app)/error";

/** Giriş ekranı da veritabanına bakar (demo mu?); ulaşamazsa aynı açıklama burada görünür. */
export default function RootErrorPage(props: React.ComponentProps<typeof ErrorPage>) {
  return <main className="px-3 py-8 sm:py-16"><ErrorPage {...props} /></main>;
}
