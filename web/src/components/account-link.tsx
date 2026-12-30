"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CircleUserIcon } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuthUser } from "@/hooks/use-auth-user";
import { cn } from "@/lib/utils";

const ACCOUNT_PAGES = ["/account", "/subscriptions"];

/** The account page once signed in; the sign-in page before. */
export function AccountLink() {
  const user = useAuthUser();
  const pathname = usePathname();

  if (user === undefined) {
    // While Firebase restores the session: the same size, so the header doesn't shift.
    return <Button variant="outline" size="icon" disabled aria-label="Account" className="opacity-0" />;
  }

  if (user === null) {
    return (
      <Link href="/signin/" className={buttonVariants({ variant: "outline" })}>
        Sign in
      </Link>
    );
  }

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
