import type { Metadata } from "next";
import { Suspense } from "react";
import { SourcePage } from "@/components/source-page";

export const metadata: Metadata = { title: "News Feed · Source" };

export default function Page() {
  // The source comes from ?slug=, which a static page only knows in the browser.
  return (
    <Suspense>
      <SourcePage />
    </Suspense>
  );
}
