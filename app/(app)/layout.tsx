import { cookies } from "next/headers";
import Link from "next/link";
import { AppSidebar } from "@/components/app-sidebar";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { viewerLabel } from "@/lib/labels";
import { getOpenWork } from "@/lib/queries/dashboard";
import { requireViewer } from "@/lib/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireViewer();
  const [work, cookieStore] = await Promise.all([getOpenWork(viewer), cookies()]);
  // Menüyü daraltan ziyaretçi sayfayı yenileyince menü yine dar açılır.
  const isOpen = cookieStore.get("sidebar_state")?.value !== "false";

  return (
    <TooltipProvider>
      <SidebarProvider defaultOpen={isOpen}>
        <AppSidebar
          viewer={viewer}
          badges={{ orders: (work.to_approve ?? 0) + (work.to_ship ?? 0), waitlist: work.to_notify ?? 0 }}
        />
        <div className="min-w-0 flex-1">
          <header className="sticky top-0 z-10 flex items-center gap-2 border-b bg-card px-2 py-1.5 md:hidden">
            <SidebarTrigger className="size-10 [&_svg]:size-5!" />
            <Link href="/dashboard" className="shrink-0 py-1.5 text-lg font-extrabold">Dokuzuncu Kulvar</Link>
            <span className="ml-auto min-w-0 truncate pr-2 text-sm">{viewerLabel(viewer)}</span>
          </header>
          <main className="mx-auto max-w-6xl px-3 py-6 sm:px-6 sm:py-8 has-data-wide:max-w-[96rem] has-data-wide:pt-5">{children}</main>
        </div>
      </SidebarProvider>
    </TooltipProvider>
  );
}
