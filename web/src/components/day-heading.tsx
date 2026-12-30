import Link from "next/link";
import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react";
import { StickyHeading } from "@/components/page-shell";
import { SidebarMenu } from "@/components/sidebar-menu";
import { Button, buttonVariants } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { dayHref } from "@/lib/items";
import { cn } from "@/lib/utils";

function DayLink({ date, label, children }: { date?: string | null; label: string; children: React.ReactNode }) {
  if (!date) {
    return (
      <Button variant="outline" size="icon" disabled aria-label={label}>
        {children}
      </Button>
    );
  }
  const text = `${label}: ${date}`;
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Link href={dayHref(date)} className={cn(buttonVariants({ variant: "outline", size: "icon" }))} />}
        aria-label={text}
      >
        {children}
      </TooltipTrigger>
      <TooltipContent side="bottom">{text}</TooltipContent>
    </Tooltip>
  );
}

export function DayHeading({
  date,
  previous,
  next,
  actions,
  children,
}: {
  date: string;
  /** The nearest days before and after with items; the arrows go there. */
  previous?: string | null;
  next?: string | null;
  /** Shown at the right end of the heading. */
  actions?: React.ReactNode;
  /** A line under it, such as the count. */
  children?: React.ReactNode;
}) {
  return (
    <StickyHeading>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <DayLink date={previous} label="Previous Date">
            <ArrowLeftIcon />
          </DayLink>
          <h1 className="text-3xl font-semibold tracking-tight whitespace-nowrap">{date}</h1>
          <DayLink date={next} label="Next Date">
            <ArrowRightIcon />
          </DayLink>
        </div>
        <div className="flex items-center gap-2">
          {actions}
          <SidebarMenu />
        </div>
      </div>
      {children ? <div className="flex flex-wrap items-center gap-3">{children}</div> : null}
    </StickyHeading>
  );
}
