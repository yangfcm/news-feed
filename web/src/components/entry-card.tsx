import Image from "next/image";
import Link from "next/link";
import { ExternalLinkIcon } from "lucide-react";
import { AudioPlayer } from "@/components/audio-player";
import { EntryTypeIcon } from "@/components/entry-type-icon";
import { YouTubePlayer } from "@/components/youtube-player";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime, formatDuration } from "@/lib/format";
import { sourceHref, type Item } from "@/lib/items";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </>
  );
}

/** One item in full: its player, details and excerpt. */
export function EntryCard({ item, eager = false }: { item: Item; eager?: boolean }) {
  const loading = eager ? "eager" : "lazy";
  const { source } = item;
  const fields = (
    <dl className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
      <Field label="Source">
        <span className="mr-1 inline-flex h-[1lh] items-center align-top">
          <EntryTypeIcon type={source.type} />
        </span>
        <Link href={sourceHref(source.slug)} className="underline-offset-4 hover:underline">
          {source.title}
        </Link>
        {source.siteUrl ? (
          <a
            href={source.siteUrl}
            target="_blank"
            rel="noreferrer"
            aria-label="Open source in new window"
            title="Open source in new window"
            className="ml-1 inline-flex h-[1lh] items-center align-top text-muted-foreground transition-colors hover:text-foreground"
          >
            <ExternalLinkIcon className="size-3.5" />
          </a>
        ) : null}
      </Field>
      <Field label="Published">{formatDateTime(item.publishedAt)}</Field>
      {item.duration ? <Field label="Duration">{formatDuration(item.duration)}</Field> : null}
      {source.categories.length ? (
        <Field label="Category">
          <span className="flex flex-wrap gap-1">
            {source.categories.map((c) => (
              <Badge key={c} variant="secondary">
                {c}
              </Badge>
            ))}
          </span>
        </Field>
      ) : null}
    </dl>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg leading-snug">
          <h2>
            {item.title}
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
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {item.videoId ? (
          <>
            <YouTubePlayer
              videoId={item.videoId}
              title={item.title}
              thumbnail={item.imageUrl ?? undefined}
              loading={loading}
            />
            {fields}
          </>
        ) : (
          <div className="flex gap-4">
            {item.imageUrl ? (
              <div className="relative size-20 shrink-0 overflow-hidden rounded-md bg-muted sm:size-24">
                <Image src={item.imageUrl} alt="" fill sizes="96px" loading={loading} className="object-contain" />
              </div>
            ) : null}
            {fields}
          </div>
        )}
        {item.audioUrl ? <AudioPlayer src={item.audioUrl} title={item.title} /> : null}
        {item.excerpt?.trim() ? (
          <p className="leading-relaxed break-words text-muted-foreground">{item.excerpt}</p>
        ) : null}
      </CardContent>
    </Card>
  );
}
