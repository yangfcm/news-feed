import Link from "next/link";
import { ExternalLinkIcon } from "lucide-react";
import { EntryDialog } from "@/components/entry-dialog";
import { EntryTypeIcon } from "@/components/entry-type-icon";
import { DialogTrigger } from "@/components/ui/dialog";
import { formatDateTime, formatDuration } from "@/lib/format";
import { sourceHref, type Item } from "@/lib/items";

/** One item in the List view: its title and a line of details; the title opens it in a modal. */
export function EntryRow({ item }: { item: Item }) {
  return (
    <div className="flex flex-col gap-1 bg-card px-4 py-3">
      <h2 className="font-medium leading-snug">
        <EntryDialog item={item}>
          {/* A span, not a button, so a long title wraps inline and the link icon follows its last line. */}
          <DialogTrigger
            nativeButton={false}
            render={<span />}
            className="cursor-pointer underline-offset-4 hover:underline"
          >
            {item.title}
          </DialogTrigger>
        </EntryDialog>
        <a
          href={item.url}
          target="_blank"
          rel="noreferrer"
          aria-label="Open in new window"
          title="Open in new window"
          className="ml-1.5 inline-flex h-[1lh] items-center align-top text-muted-foreground transition-colors hover:text-foreground"
        >
          <ExternalLinkIcon className="size-4" />
        </a>
      </h2>
      <p className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <EntryTypeIcon type={item.source.type} className="size-3" />
          <Link href={sourceHref(item.source.slug)} className="underline-offset-4 hover:text-foreground hover:underline">
            {item.source.title}
          </Link>
        </span>
        <span>· {formatDateTime(item.publishedAt)}</span>
        {item.duration ? <span>· {formatDuration(item.duration)}</span> : null}
      </p>
    </div>
  );
}
