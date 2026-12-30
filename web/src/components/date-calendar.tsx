"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { enUS } from "react-day-picker/locale";
import type { User } from "firebase/auth";
import { Calendar } from "@/components/ui/calendar";
import { useApi } from "@/hooks/use-api";
import { useBrowserToday } from "@/hooks/use-browser-today";
import { parseDateString, toDateString } from "@/lib/format";
import { dayHref, getCalendar } from "@/lib/items";

/** The first of the month a date is in. */
function monthOf(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

/** A month of days; the days with items are bold and open their page, the rest are disabled. */
export function DateCalendar({ user, selected }: { user: User; selected: string }) {
  const router = useRouter();
  const browserToday = useBrowserToday();
  const [month, setMonth] = useState(() => monthOf(parseDateString(selected)));

  // When another day is chosen, by the arrows or a link, show its month.
  const [shownFor, setShownFor] = useState(selected);
  if (shownFor !== selected) {
    setShownFor(selected);
    setMonth(monthOf(parseDateString(selected)));
  }

  const from = toDateString(month);
  const to = toDateString(new Date(month.getFullYear(), month.getMonth() + 1, 1));
  const counts = useApi(user, `${from} ${to}`, (u) => getCalendar(u, from, to));
  const days = counts.status === "ready" ? counts.data.days : [];
  const available = new Set(days.map((d) => d.date));
  const today = browserToday ? parseDateString(browserToday) : undefined;

  return (
    <Calendar
      mode="single"
      required
      locale={enUS}
      showOutsideDays={false}
      selected={parseDateString(selected)}
      month={month}
      onMonthChange={setMonth}
      // Nothing is published in the future.
      endMonth={today}
      today={today ?? new Date(0)}
      disabled={(date) => !available.has(toDateString(date))}
      modifiers={{ hasContent: days.map((d) => parseDateString(d.date)) }}
      modifiersClassNames={{
        hasContent: "font-semibold [&_button]:font-semibold [&_button]:cursor-pointer",
      }}
      onSelect={(date) => router.push(dayHref(toDateString(date)))}
      aria-busy={counts.status === "loading"}
      className="brand w-full rounded-lg border [--cell-size:--spacing(9)]"
      classNames={{ root: "w-full" }}
    />
  );
}
