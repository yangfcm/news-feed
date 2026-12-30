"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { CalendarCheckIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { useBrowserToday } from "@/hooks/use-browser-today";
import { cn } from "@/lib/utils";

/** The home page, which shows today. `active` is worked out from the address unless given. */
export function TodayLink({ active }: { active?: boolean }) {
  return active === undefined ? <CurrentTodayLink /> : <TodayButton active={active} />;
}

function CurrentTodayLink() {
  const pathname = usePathname();
  const date = useSearchParams().get("date");
  const today = useBrowserToday();
  return <TodayButton active={pathname === "/" && (!date || date === today)} />;
}

function TodayButton({ active }: { active: boolean }) {
  return (
    <Link
      href="/"
      aria-label="Today"
      aria-current={active ? "page" : undefined}
      className={cn(
        buttonVariants({ variant: active ? "default" : "outline" }),
        active && "brand",
        "max-xs:w-8 max-xs:px-0 max-xs:has-data-[icon=inline-start]:pl-0",
      )}
    >
      <CalendarCheckIcon data-icon="inline-start" />
      <span className="hidden xs:inline">Today</span>
    </Link>
  );
}
