"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CircleUserIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuthUser } from "@/hooks/use-auth-user";
import { cn } from "@/lib/utils";

const ACCOUNT_PAGES = ["/account", "/subscriptions"];

/** The account page. Nothing until someone is signed in. */
export function AccountLink() {
  const user = useAuthUser();
  const pathname = usePathname();

  if (!user) return null;

  const active = ACCOUNT_PAGES.some((page) => pathname.startsWith(page));
  const label = `Account (${user.email})`;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Link
            href="/account/"
            aria-current={active ? "page" : undefined}
            className={cn(buttonVariants({ variant: active ? "default" : "outline", size: "icon" }), active && "brand")}
          />
        }
        aria-label={label}
      >
        <CircleUserIcon />
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}
