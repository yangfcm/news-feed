import Link from "next/link";
import { EntryTypeIcon } from "@/components/entry-type-icon";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { countLabel, formatDateTime } from "@/lib/format";
import { sourceHref } from "@/lib/items";
import type { Subscription } from "@/lib/subscriptions";
import { cn } from "@/lib/utils";

/** The sidebar list of every source, for moving between their pages. */
export function SourceList({ sources, selected }: { sources: Subscription[]; selected?: string }) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>All Sources</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col">
          {sources.map((source) => {
            const current = source.slug === selected;
            return (
              <li key={source.feedId}>
                <Link
                  href={sourceHref(source.slug)}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "flex items-center justify-between gap-3 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-muted",
                    current
                      ? "bg-brand font-medium text-brand-foreground hover:bg-brand/80"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span className="min-w-0 truncate">{source.title}</span>
                  <span className="shrink-0 text-xs opacity-60">{source.itemCount}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

/** Every source, each a link to its page, for the sources page. */
export function SourceDirectory({ sources }: { sources: Subscription[] }) {
  return (
    <Card className="py-0">
      <CardContent className="px-0">
        <ul className="divide-y">
          {sources.map((source) => (
            <li key={source.feedId}>
              <Link
                href={sourceHref(source.slug)}
                className="group flex flex-wrap items-center gap-x-4 gap-y-1 px-(--card-spacing) py-3 transition-colors hover:bg-muted"
              >
                <span className="flex min-w-0 flex-1 items-center gap-2 font-medium">
                  <EntryTypeIcon type={source.type} className="size-4" />
                  <span className="min-w-0">{source.title}</span>
                </span>
                <span className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
                  {source.categories.map((c) => (
                    <Badge key={c} variant="secondary" className="hidden group-hover:bg-background sm:inline-flex">
                      {c}
                    </Badge>
                  ))}
                  <span className="sm:ml-1">{countLabel(source.itemCount, "item")}</span>
                  {source.latestItemAt ? (
                    <span className="hidden sm:inline">· latest {formatDateTime(source.latestItemAt).slice(0, 10)}</span>
                  ) : null}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
