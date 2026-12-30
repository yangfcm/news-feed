"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { ApiError, errorMessage } from "@/lib/api";

export type ApiState<T> =
  | { status: "loading" }
  | { status: "ready"; data: T }
  | { status: "error"; code: string; message: string; retry: () => void };

/**
 * Load something from the API as the user, again whenever `key` changes. A user whose email
 * isn't verified, or whose token doesn't know it yet, is sent to the account page to sort it out.
 */
export function useApi<T>(user: User | null | undefined, key: string, load: (user: User) => Promise<T>): ApiState<T> {
  const router = useRouter();
  const [result, setResult] = useState<{ key: string; state: ApiState<T> } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    load(user).then(
      (data) => {
        if (!cancelled) setResult({ key, state: { status: "ready", data } });
      },
      (err) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.code === "email_not_verified") {
          router.replace("/account/");
          return;
        }
        const retry = () => {
          setResult(null);
          setAttempt((n) => n + 1);
        };
        const code = err instanceof ApiError ? err.code : "unavailable";
        setResult({ key, state: { status: "error", code, message: errorMessage(err), retry } });
      },
    );
    return () => {
      cancelled = true;
    };
    // `load` is a new function each render; `key` says when it asks for something else.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, key, attempt, router]);

  return result && result.key === key ? result.state : { status: "loading" };
}
