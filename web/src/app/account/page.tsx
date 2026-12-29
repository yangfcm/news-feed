import type { Metadata } from "next";
import { AccountPage } from "@/components/auth/account-page";

export const metadata: Metadata = { title: "News Feed · Your account" };

export default function Page() {
  return <AccountPage />;
}
