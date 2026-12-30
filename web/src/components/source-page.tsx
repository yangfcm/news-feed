"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { ExternalLinkIcon } from "lucide-react";
import type { User } from "firebase/auth";
import { FormMessage } from "@/components/auth/auth-shell";
import { EntryTypeIcon } from "@/components/entry-type-icon";
import { EntryViews } from "@/components/entry-views";
import { LoadMore } from "@/components/load-more";
import { PageShell, StickyHeading } from "@/components/page-shell";
import { SidebarMenu } from "@/components/sidebar-menu";
import { SourceList } from "@/components/source-list";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ViewSwitcher } from "@/components/view-switcher";
import { useApi } from "@/hooks/use-api";
import { useSignedInUser } from "@/hooks/use-signed-in-user";
import { countLabel } from "@/lib/format";
import { getSourceItems, type Item, type SourcePage as Page } from "@/lib/items";
import { listSubscriptions } from "@/lib/subscriptions";

/** A source's page: everything it has published, newest first. The source is ?slug=. */
export function SourcePage() {
  const user = useSignedInUser();
  const slug = useSearchParams().get("slug") ?? "";
  const sources = useApi(user, "subscriptions", listSubscriptions);
  const first = useApi(user, slug, (u) => getSourceItems(u, slug));

  const sidebar = sources.status === "ready" && sources.data.length ? <SourceList sources={sources.data} selected={slug} /> : null;

  if (first.status === "loading" || !user) {
    return (
      <PageShell sidebar={sidebar}>
        <p className="text-muted-foreground">Loading…</p>
      </PageShell>
    );
  }

  if (first.status === "error") {
    return (
      <PageShell sidebar={sidebar}>
        {first.code === "not_subscribed" || first.code === "not_found" ? (
          <NotFollowed />
        ) : (
          <div className="flex flex-col items-start gap-4">
            <FormMessage>{first.message}</FormMessage>
            <Button onClick={first.retry} className="cursor-pointer">
              Try again
            </Button>
          </div>
        )}
      </PageShell>
    );
  }

  const total = sources.status === "ready" ? sources.data.find((s) => s.slug === slug)?.itemCount : undefined;
  return (
    <PageShell sidebar={sidebar}>
      <SourceHeading page={first.data} total={total} />
      <SourceEntries key={slug} user={user} slug={slug} first={first.data} />
    </PageShell>
  );
}

function SourceHeading({ page, total }: { page: Page; total?: number }) {
  const { source } = page;
  return (
    <StickyHeading>
      <div className="flex items-start justify-between gap-4">
        <h1 className="min-w-0 text-3xl font-semibold tracking-tight">
          {source.title}
          {source.siteUrl ? (
            <a
              href={source.siteUrl}
              target="_blank"
              rel="noreferrer"
              aria-label="Open source in new window"
              title="Open source in new window"
              className="ml-2 inline-flex h-[1lh] items-center align-top text-muted-foreground transition-colors hover:text-foreground"
            >
              <ExternalLinkIcon className="size-5" />
            </a>
          ) : null}
        </h1>
        <div className="flex shrink-0 items-center gap-2 py-0.5">
          <ViewSwitcher scope="source" />
          <SidebarMenu />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
        <EntryTypeIcon type={source.type} className="size-4" />
        <span className="mr-1">{source.type}</span>
        {total !== undefined ? <Badge variant="secondary">{countLabel(total, "item")}</Badge> : null}
        {source.categories.map((c) => (
          <Badge key={c} variant="outline">
            {c}
          </Badge>
        ))}
      </div>
    </StickyHeading>
  );
}

/** The first page of items, then the next one each time the reader reaches the end. */
function SourceEntries({ user, slug, first }: { user: User; slug: string; first: Page }) {
  const [items, setItems] = useState<Item[]>(first.items);
  const [next, setNext] = useState(first.next);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const inFlight = useRef(false);

  async function load() {
    if (inFlight.current || !next) return;
    inFlight.current = true;
    setLoading(true);
    setFailed(false);
    try {
      const page = await getSourceItems(user, slug, next);
      setItems((current) => [...current, ...page.items]);
      setNext(page.next);
    } catch {
      setFailed(true);
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }

  if (!items.length) {
    return <p className="text-muted-foreground">Nothing from this source yet. Its items are fetched every 12 hours.</p>;
  }

  return (
    <div className="flex flex-col gap-8">
      {/* The first cards are above the fold on any viewport, so their images load eagerly. */}
      <EntryViews scope="source" items={items} eager={4} />
      {next && !failed && !loading ? <LoadMore key={items.length} onLoad={load} /> : null}
      {loading ? <p className="text-center text-sm text-muted-foreground">Loading…</p> : null}
      {failed ? (
        <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
          Couldn&apos;t load more items.
          <Button variant="outline" size="sm" onClick={load} className="cursor-pointer">
            Retry
          </Button>
        </p>
      ) : null}
    </div>
  );
}

function NotFollowed() {
  return (
    <>
      <h1 className="mb-6 text-3xl font-semibold tracking-tight">Source</h1>
      <Card>
        <CardContent className="flex flex-col gap-2 text-muted-foreground">
          <p>You don&apos;t follow this source.</p>
          <p>
            <Link href="/sources/" className="text-foreground underline underline-offset-4">
              All sources
            </Link>
          </p>
        </CardContent>
      </Card>
    </>
  );
}
