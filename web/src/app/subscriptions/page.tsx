import type { Metadata } from "next";
import { SubscriptionsPage } from "@/components/subscriptions/subscriptions-page";

export const metadata: Metadata = { title: "News Feed · Subscriptions" };

export default function Page() {
  return <SubscriptionsPage />;
}
