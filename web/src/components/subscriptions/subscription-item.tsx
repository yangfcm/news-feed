"use client";

import { useState } from "react";
import type { User } from "firebase/auth";
import { Mic, Rss, SquarePlay } from "lucide-react";
import { Field, FormMessage } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { CategoryInput } from "@/components/subscriptions/category-input";
import {
  errorMessage,
  parseCategories,
  removeSubscription,
  updateSubscription,
  type SourceType,
  type Subscription,
} from "@/lib/subscriptions";

const ICONS: Record<SourceType, typeof Rss> = {
  Blog: Rss,
  Podcast: Mic,
  YouTube: SquarePlay,
};

/** When the source was last fetched, or why it couldn't be. */
function FetchStatus({ subscription }: { subscription: Subscription }) {
  if (subscription.lastError)
    return (
      <p className="text-xs text-destructive">
        Last fetch failed: {subscription.lastError}
      </p>
    );
  if (!subscription.fetchedAt)
    return (
      <p className="text-xs text-muted-foreground">
        Waiting for the first fetch.
      </p>
    );
  const when = new Date(subscription.fetchedAt).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return <p className="text-xs text-muted-foreground">Updated {when}.</p>;
}

/** One subscription: shown, edited, or about to be removed. */
export function SubscriptionItem({
  user,
  subscription,
  known,
  onChanged,
  onRemoved,
}: {
  user: User;
  subscription: Subscription;
  known: string[];
  onChanged: (subscription: Subscription) => void;
  onRemoved: (feedId: string) => void;
}) {
  const [mode, setMode] = useState<"view" | "edit" | "remove">("view");
  const [title, setTitle] = useState("");
  const [categories, setCategories] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const Icon = ICONS[subscription.type];
  const editId = `edit-${subscription.feedId}`;

  function startEditing() {
    setTitle(subscription.customTitle ?? "");
    setCategories(subscription.categories.join(", "));
    setError(null);
    setMode("edit");
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const updated = await updateSubscription(user, subscription.feedId, {
        // Empty: back to the source's own name.
        title: title.trim() || null,
        categories: parseCategories(categories),
      });
      onChanged(updated);
      setMode("view");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  async function remove() {
    setPending(true);
    setError(null);
    try {
      await removeSubscription(user, subscription.feedId);
      onRemoved(subscription.feedId);
    } catch (err) {
      setError(errorMessage(err));
      setPending(false);
    }
  }

  if (mode === "edit") {
    return (
      <li className="p-4">
        <form onSubmit={save} className="flex flex-col gap-4">
          <Field
            label="Name"
            id={`${editId}-title`}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={subscription.sourceTitle}
            autoComplete="off"
          />
          <CategoryInput
            id={`${editId}-categories`}
            value={categories}
            onChange={setCategories}
            known={known}
          />
          {error ? <FormMessage>{error}</FormMessage> : null}
          <div className="flex gap-2">
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={pending}
              onClick={() => setMode("view")}
            >
              Cancel
            </Button>
          </div>
        </form>
      </li>
    );
  }

  return (
    <li className="flex flex-col gap-3 p-4">
      <div className="flex items-start gap-3">
        <Icon
          className="mt-0.5 size-4 shrink-0 text-muted-foreground"
          aria-label={subscription.type}
        />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <a
            href={subscription.siteUrl ?? subscription.url}
            target="_blank"
            rel="noreferrer"
            className="truncate font-medium hover:underline"
          >
            {subscription.title}
          </a>
          {subscription.customTitle ? (
            <p className="truncate text-xs text-muted-foreground">
              {subscription.sourceTitle}
            </p>
          ) : null}
          {subscription.categories.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {subscription.categories.map((category) => (
                <span
                  key={category}
                  className="rounded-full bg-muted px-2 py-0.5 text-xs"
                >
                  {category}
                </span>
              ))}
            </div>
          ) : null}
          <FetchStatus subscription={subscription} />
        </div>
        {mode === "view" ? (
          <div className="flex shrink-0 gap-1">
            <Button variant="ghost" size="sm" onClick={startEditing}>
              Edit
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setError(null);
                setMode("remove");
              }}
            >
              Remove
            </Button>
          </div>
        ) : null}
      </div>
      {mode === "remove" ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted/50 p-3 text-sm">
          <span className="flex-1">Stop following {subscription.title}?</span>
          <Button
            variant="destructive"
            size="sm"
            disabled={pending}
            onClick={() => void remove()}
          >
            {pending ? "Removing…" : "Remove"}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() => setMode("view")}
          >
            Cancel
          </Button>
        </div>
      ) : null}
      {error ? <FormMessage>{error}</FormMessage> : null}
    </li>
  );
}
