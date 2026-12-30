"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { User } from "firebase/auth";
import { AuthStatus } from "@/components/auth-status";
import { FormMessage } from "@/components/auth/auth-shell";
import { DateCalendar } from "@/components/date-calendar";
import { DayHeading } from "@/components/day-heading";
import { EntryCount, EntryFilterProvider, EntryFilters } from "@/components/entry-filters";
import { EntryViews } from "@/components/entry-views";
import { PageShell } from "@/components/page-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ViewSwitcher } from "@/components/view-switcher";
import { useApi } from "@/hooks/use-api";
import { useAuthUser } from "@/hooks/use-auth-user";
import { useBrowserToday } from "@/hooks/use-browser-today";
import { isDateString } from "@/lib/format";
import { dayHref, getDay, type Day } from "@/lib/items";
import { toFilterItem } from "@/lib/filters";

/** The home page: a day's items, today unless the address asks for another with ?date=. */
export function DayPage() {
  const user = useAuthUser();
  const asked = useSearchParams().get("date");
  const today = useBrowserToday();

  if (user === null) return <Welcome />;
  if (!user || !today) return <Loading />;

  const date = isDateString(asked) ? asked : today;
  return <SignedInDay key={date} user={user} date={date} isToday={date === today} />;
}

function SignedInDay({ user, date, isToday }: { user: User; date: string; isToday: boolean }) {
  const day = useApi(user, date, (u) => getDay(u, date));
  const calendar = <DateCalendar user={user} selected={date} />;

  if (day.status !== "ready") {
    return (
      <PageShell sidebar={calendar}>
        <DayHeading date={date} />
        {day.status === "loading" ? (
          <p className="text-muted-foreground">Loading…</p>
        ) : (
          <div className="flex flex-col items-start gap-4">
            <FormMessage>{day.message}</FormMessage>
            <Button onClick={day.retry} className="cursor-pointer">
              Try again
            </Button>
          </div>
        )}
      </PageShell>
    );
  }

  const { items, previous, next } = day.data;
  if (!items.length) {
    return (
      <PageShell sidebar={calendar}>
        <DayHeading date={date} previous={previous} next={next} />
        <EmptyDay day={day.data} isToday={isToday} />
      </PageShell>
    );
  }

  return (
    <EntryFilterProvider items={items.map(toFilterItem)}>
      <PageShell
        sidebar={
          <>
            {calendar}
            <EntryFilters />
          </>
        }
      >
        <DayHeading date={date} previous={previous} next={next} actions={<ViewSwitcher scope="date" />}>
          <Badge variant="secondary">
            <EntryCount />
          </Badge>
        </DayHeading>
        {/* The first cards are above the fold on any viewport, so their images load eagerly. */}
        <EntryViews scope="date" items={items} eager={2} filtered />
      </PageShell>
    </EntryFilterProvider>
  );
}

function EmptyDay({ day, isToday }: { day: Day; isToday: boolean }) {
  const link = (date: string) => (
    <Link href={dayHref(date)} className="text-foreground underline underline-offset-4">
      {date}
    </Link>
  );

  return (
    <Card>
      <CardContent className="flex flex-col gap-2 text-muted-foreground">
        {day.previous || day.next ? (
          <>
            <p>{isToday ? "Nothing new today yet." : `Nothing on ${day.date}.`}</p>
            {day.previous ? <p>Before it: {link(day.previous)}</p> : null}
            {day.next ? <p>After it: {link(day.next)}</p> : null}
          </>
        ) : (
          <>
            <p>Nothing to read yet.</p>
            <p>
              Follow some sources on the{" "}
              <Link href="/subscriptions/" className="text-foreground underline underline-offset-4">
                Subscriptions
              </Link>{" "}
              page. Their items are fetched every 12 hours.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function Loading() {
  return (
    <PageShell>
      <p className="text-muted-foreground">Loading…</p>
    </PageShell>
  );
}

/** For a visitor who isn't signed in. */
function Welcome() {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-4 py-12">
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">News Feed</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <p className="text-sm text-muted-foreground">
            Follow podcasts, YouTube channels and blogs, and read what they publish day by day.
          </p>
          <AuthStatus />
        </CardContent>
      </Card>
    </main>
  );
}
