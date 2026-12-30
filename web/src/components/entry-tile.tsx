import Image from "next/image";
import Link from "next/link";
import { ExternalLinkIcon } from "lucide-react";
import { EntryDialog } from "@/components/entry-dialog";
import { EntryTypeIcon } from "@/components/entry-type-icon";
import { Card, CardContent } from "@/components/ui/card";
import { DialogTrigger } from "@/components/ui/dialog";
import { formatDateTime, formatDuration, youtubePoster } from "@/lib/format";
import { sourceHref, type Item } from "@/lib/items";

/** One item in the Card view: thumbnail, title and details; the thumbnail and title open it in a modal. */
export function EntryTile({ item, eager = false }: { item: Item; eager?: boolean }) {
  const thumbnail = item.imageUrl || (item.videoId ? youtubePoster(item.videoId) : "");

  return (
    <EntryDialog item={item}>
      <Card className="h-full pt-0">
        <DialogTrigger
          tabIndex={-1}
          aria-hidden
          className="relative block aspect-video w-full cursor-pointer overflow-hidden bg-muted"
        >
          {thumbnail ? (
            <Image
              src={thumbnail}
              alt=""
              fill
              sizes="(min-width: 768px) 300px, 100vw"
              loading={eager ? "eager" : "lazy"}
              className="object-contain transition-transform hover:scale-105"
            />
          ) : (
            <span className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
              {item.source.type}
            </span>
          )}
        </DialogTrigger>
        <CardContent className="flex flex-1 flex-col gap-2">
          <div className="flex items-start gap-1.5 leading-snug">
            <h2 className="line-clamp-3 min-w-0 flex-1 font-medium">
              <DialogTrigger
                nativeButton={false}
                render={<span />}
                className="cursor-pointer underline-offset-4 hover:underline"
              >
                {item.title}
              </DialogTrigger>
            </h2>
            <a
              href={item.url}
              target="_blank"
              rel="noreferrer"
              aria-label="Open in new window"
              title="Open in new window"
              className="inline-flex h-[1lh] shrink-0 items-center text-muted-foreground transition-colors hover:text-foreground"
            >
              <ExternalLinkIcon className="size-4" />
            </a>
          </div>
          <div className="mt-auto flex flex-col gap-0.5 text-xs text-muted-foreground">
            <span className="flex min-w-0 items-center gap-1">
              <EntryTypeIcon type={item.source.type} className="size-3" />
              <Link
                href={sourceHref(item.source.slug)}
                className="truncate underline-offset-4 hover:text-foreground hover:underline"
              >
                {item.source.title}
              </Link>
            </span>
            <span>
              {formatDateTime(item.publishedAt)}
              {item.duration ? ` · ${formatDuration(item.duration)}` : null}
            </span>
          </div>
        </CardContent>
      </Card>
    </EntryDialog>
  );
}
