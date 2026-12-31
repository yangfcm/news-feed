"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { FormMessage } from "@/components/auth/auth-shell";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AddSubscriptionForm } from "@/components/subscriptions/add-subscription-form";
import { SubscriptionItem } from "@/components/subscriptions/subscription-item";
import { useAuthUser } from "@/hooks/use-auth-user";
import { clearItemCache } from "@/lib/items";
import {
  ApiError,
  errorMessage,
  listSubscriptions,
  sortByTitle,
  type Subscription,
} from "@/lib/subscriptions";
import { cn } from "@/lib/utils";

/** Every category the user has, in alphabetical order, each with how many sources it has. */
function countCategories(list: Subscription[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const s of list)
    for (const c of s.categories) counts.set(c, (counts.get(c) ?? 0) + 1);
  return [...counts].sort(([a], [b]) => a.localeCompare(b));
}

/** The signed-in user's subscriptions: add, rename, categorise and remove them. */
export function SubscriptionsPage() {
  const router = useRouter();
  const user = useAuthUser();
  const [subscriptions, setSubscriptions] = useState<Subscription[] | null>(
    null,
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // The category shown; null for all of them.
  const [category, setCategory] = useState<string | null>(null);

  useEffect(() => {
    if (user === undefined) return;
    if (user === null) {
      router.replace("/signin/");
      return;
    }
    let cancelled = false;
    listSubscriptions(user).then(
      (list) => {
        if (cancelled) return;
        setSubscriptions(sortByTitle(list));
        setLoadError(null);
      },
      (err) => {
        if (cancelled) return;
        // Not verified yet, or the token doesn't know it is: the account page sorts that out.
        if (err instanceof ApiError && err.code === "email_not_verified")
          router.replace("/account/");
        else setLoadError(errorMessage(err));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [user, router, attempt]);

  if (!user || (!subscriptions && !loadError)) {
    return (
      <main className="mx-auto w-full max-w-2xl px-4 py-10">
        <p className="text-sm text-muted-foreground">Loading…</p>
      </main>
    );
  }

  if (!subscriptions) {
    return (
      <main className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-10">
        <FormMessage>{loadError}</FormMessage>
        <Button
          className="self-start"
          onClick={() => {
            setLoadError(null);
            setAttempt((n) => n + 1);
          }}
        >
          Try again
        </Button>
      </main>
    );
  }

  const list = subscriptions;
  const categories = countCategories(list);
  const known = categories.map(([name]) => name);
  // A category that no longer has any sources shows them all again.
  const shownCategory = category && known.includes(category) ? category : null;
  const shown = shownCategory
    ? list.filter((s) => s.categories.includes(shownCategory))
    : list;

  function onAdded(added: Subscription): string {
    // The reading pages show sources by these names and categories: ask again next time.
    clearItemCache();
    if (list.some((s) => s.feedId === added.feedId))
      return `You already follow ${added.title}.`;
    setSubscriptions(sortByTitle([...list, added]));
    return added.fetchedAt
      ? `Added ${added.title}.`
      : `Added ${added.title}. Its items usually appear within a few minutes.`;
  }

  function onChanged(changed: Subscription) {
    clearItemCache();
    setSubscriptions(
      sortByTitle(list.map((s) => (s.feedId === changed.feedId ? changed : s))),
    );
  }

  function onRemoved(feedId: string) {
    clearItemCache();
    setSubscriptions(list.filter((s) => s.feedId !== feedId));
  }

  const filterButton = (label: string, value: string | null, count: number) => (
    <button
      key={label}
      type="button"
      onClick={() => setCategory(value)}
      aria-pressed={shownCategory === value}
      className={cn(
        "cursor-pointer rounded-full border px-3 py-1 text-sm",
        shownCategory === value
          ? "border-primary bg-primary text-primary-foreground"
          : "hover:bg-muted",
      )}
    >
      {label} <span className="opacity-60">{count}</span>
    </button>
  );

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-10">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Subscriptions</h1>
        <Link href="/account/" className={buttonVariants({ variant: "ghost" })}>
          Account
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Add a source</CardTitle>
        </CardHeader>
        <CardContent>
          <AddSubscriptionForm user={user} known={known} onAdded={onAdded} />
        </CardContent>
      </Card>

      {list.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          You don&apos;t follow any sources yet. Add one above.
        </p>
      ) : (
        <section className="flex flex-col gap-3">
          {categories.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {filterButton("All", null, list.length)}
              {categories.map(([name, count]) =>
                filterButton(name, name, count),
              )}
            </div>
          ) : null}
          <ul className="divide-y rounded-xl border">
            {shown.map((subscription) => (
              <SubscriptionItem
                key={subscription.feedId}
                user={user}
                subscription={subscription}
                known={known}
                onChanged={onChanged}
                onRemoved={onRemoved}
              />
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
