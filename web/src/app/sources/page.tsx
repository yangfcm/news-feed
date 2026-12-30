import type { Metadata } from "next";
import { SourcesPage } from "@/components/sources-page";

export const metadata: Metadata = { title: "News Feed · My Sources" };

export default function Page() {
  return <SourcesPage />;
}
