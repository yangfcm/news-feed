"use client";

import Link from "next/link";
import { SettingsIcon } from "lucide-react";
import { FormMessage } from "@/components/auth/auth-shell";
import { PageShell } from "@/components/page-shell";
import { SourceDirectory } from "@/components/source-list";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { useApi } from "@/hooks/use-api";
import { useSignedInUser } from "@/hooks/use-signed-in-user";
import { countLabel } from "@/lib/format";
import { listSubscriptions } from "@/lib/subscriptions";
import { cn } from "@/lib/utils";

/** Every source the user follows, each a link to its items. */
export function SourcesPage() {
  const user = useSignedInUser();
  const sources = useApi(user, "subscriptions", listSubscriptions);

  return (
    <PageShell>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-semibold tracking-tight">My Sources</h1>
          {sources.status === "ready" ? (
            <Badge variant="secondary">{countLabel(sources.data.length, "source")}</Badge>
          ) : null}
        </div>
        <Link href="/subscriptions/" className={cn(buttonVariants({ variant: "outline" }))}>
          <SettingsIcon data-icon="inline-start" />
          Manage
        </Link>
      </div>
      {sources.status === "loading" ? (
        <p className="text-muted-foreground">Loading…</p>
      ) : sources.status === "error" ? (
        <div className="flex flex-col items-start gap-4">
          <FormMessage>{sources.message}</FormMessage>
          <Button onClick={sources.retry}>
            Try again
          </Button>
        </div>
      ) : sources.data.length ? (
        <SourceDirectory sources={sources.data} />
      ) : (
        <p className="text-muted-foreground">
          You don&apos;t follow any sources yet.{" "}
          <Link href="/subscriptions/" className="text-foreground underline underline-offset-4">
            Add some
          </Link>
          .
        </p>
      )}
    </PageShell>
  );
}
