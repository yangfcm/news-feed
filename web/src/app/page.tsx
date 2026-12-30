import { Suspense } from "react";
import { DayPage } from "@/components/day-page";
import { authConfigured } from "@/lib/firebase-config";

export default function Home() {
  if (!authConfigured) {
    return (
      <main className="mx-auto w-full max-w-sm flex-1 px-4 py-12">
        <p className="text-sm text-muted-foreground">Firebase isn&apos;t configured. Fill in web/.env.local.</p>
      </main>
    );
  }
  // The day comes from ?date=, which a static page only knows in the browser.
  return (
    <Suspense>
      <DayPage />
    </Suspense>
  );
}
