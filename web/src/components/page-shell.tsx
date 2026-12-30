import { SidebarProvider } from "@/components/sidebar-menu";

/**
 * The two-column layout the reading pages share: content on the left, sidebar on the right.
 * On narrower screens the sidebar opens from a button in the page's heading instead
 * (SidebarMenu). Without a sidebar the page is a single column.
 */
export function PageShell({ sidebar, children }: { sidebar?: React.ReactNode; children: React.ReactNode }) {
  if (!sidebar) {
    return (
      <div className="mx-auto w-full max-w-7xl px-4 py-8">
        <main className="min-w-0">{children}</main>
      </div>
    );
  }

  return (
    <div className="mx-auto grid w-full max-w-7xl gap-8 px-4 py-8 lg:grid-cols-[minmax(0,1fr)_320px]">
      <main className="min-w-0">
        <SidebarProvider sidebar={sidebar}>{children}</SidebarProvider>
      </main>
      {/* Scrolls on its own when taller than the viewport; `*:shrink-0` as in SidebarMenu, `-m-px p-px` keeps the cards' rings unclipped. */}
      <aside className="sticky top-22 -m-px hidden max-h-[calc(100dvh-7.5rem)] flex-col gap-6 self-start overflow-y-auto p-px *:shrink-0 lg:flex">
        {sidebar}
      </aside>
    </div>
  );
}

/** A heading that stays under the site header while the page scrolls. */
export function StickyHeading({ children }: { children: React.ReactNode }) {
  return (
    <div className="sticky top-14 z-30 -mt-3 mb-3 flex flex-col gap-2 bg-background/95 py-3 backdrop-blur supports-backdrop-filter:bg-background/80">
      {children}
    </div>
  );
}
