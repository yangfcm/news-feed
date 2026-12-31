// Asks GitHub Actions to run the fetcher now, for sources that are new or out of date. The Worker
// doesn't fetch them itself: parsing a whole feed takes more CPU than the free plan allows.

export type DispatchConfig = {
  /** A fine-grained token with Actions: write on the repository. Without it nothing is asked. */
  token?: string;
  /** owner/name. */
  repository?: string;
  apiBase?: string;
};

/** Never throws: if it doesn't work, the next scheduled run fetches the source anyway. */
export async function requestFetch({ token, repository, apiBase = "https://api.github.com" }: DispatchConfig): Promise<void> {
  if (!token || !repository) {
    console.log("GITHUB_DISPATCH_TOKEN is not set: the source waits for the next fetch.");
    return;
  }
  try {
    const response = await fetch(`${apiBase}/repos/${repository}/actions/workflows/fetch.yml/dispatches`, {
      method: "POST",
      signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "User-Agent": "news-feed",
      },
      body: JSON.stringify({ ref: "main", inputs: { only_stale: "true" } }),
    });
    if (!response.ok) console.error(`Couldn't start the fetch workflow: HTTP ${response.status}`);
    await response.body?.cancel();
  } catch (err) {
    console.error(`Couldn't start the fetch workflow: ${err instanceof Error ? err.message : err}`);
  }
}
