import Link from "next/link";
import { Suspense } from "react";
import { AccountLink } from "@/components/account-link";
import { Logo } from "@/components/logo";
import { ModeToggle } from "@/components/mode-toggle";
import { NavigationProgressBar } from "@/components/navigation-progress";
import { SignedIn } from "@/components/signed-in";
import { SourcesLink } from "@/components/sources-link";
import { ThemeColorPicker } from "@/components/theme-color-picker";
import { TodayLink } from "@/components/today-link";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur supports-backdrop-filter:bg-background/80">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-4">
        <Link href="/" className="flex items-center gap-2 text-lg font-semibold tracking-tight">
          <Logo />
          <span className="hidden sm:inline">News Feed</span>
        </Link>
        <div className="flex items-center gap-2">
          <SignedIn>
            {/* It reads the page's ?date=, which a static page only knows in the browser. */}
            <Suspense fallback={<TodayLink active={false} />}>
              <TodayLink />
            </Suspense>
            <SourcesLink />
          </SignedIn>
          <ThemeColorPicker />
          <ModeToggle />
          <AccountLink />
        </div>
      </div>
      <NavigationProgressBar />
    </header>
  );
}
