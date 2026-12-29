"use client";

import { useState } from "react";
import type { User } from "firebase/auth";
import { Field, FormMessage } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { CategoryInput } from "@/components/subscriptions/category-input";
import {
  addSubscription,
  errorMessage,
  parseCategories,
  type Subscription,
} from "@/lib/subscriptions";

/**
 * Follow a new source. Adding takes a moment: the server fetches the address to check it is a
 * feed, and to learn its name. `onAdded` answers with the sentence to show.
 */
export function AddSubscriptionForm({
  user,
  known,
  onAdded,
}: {
  user: User;
  known: string[];
  onAdded: (subscription: Subscription) => string;
}) {
  const [url, setUrl] = useState("");
  const [categories, setCategories] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      const subscription = await addSubscription(
        user,
        url,
        parseCategories(categories),
      );
      setNotice(onAdded(subscription));
      setUrl("");
      setCategories("");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Field
          label="Address"
          id="add-url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://example.com/feed.xml"
          required
          autoComplete="off"
          inputMode="url"
        />
        <p className="text-xs text-muted-foreground">
          A blog&apos;s or podcast&apos;s feed, a blog&apos;s home page, or a
          YouTube channel.
        </p>
      </div>
      <CategoryInput
        id="add-categories"
        value={categories}
        onChange={setCategories}
        known={known}
      />
      {error ? <FormMessage>{error}</FormMessage> : null}
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Adding…" : "Add"}
      </Button>
      {notice ? <FormMessage tone="notice">{notice}</FormMessage> : null}
    </form>
  );
}
