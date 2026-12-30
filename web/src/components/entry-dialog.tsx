import { EntryCard } from "@/components/entry-card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import type { Item } from "@/lib/items";

/**
 * The item as the Article view shows it, player included, in a modal. Opened by any
 * DialogTrigger among the children; closing it unmounts the player, which stops playback.
 */
export function EntryDialog({ item, children }: { item: Item; children: React.ReactNode }) {
  return (
    <Dialog disablePointerDismissal>
      {children}
      <DialogContent
        aria-label={item.title}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto p-0 sm:max-w-3xl *:data-[slot=card]:ring-0 **:data-[slot=card-header]:pr-12"
      >
        <EntryCard item={item} eager />
      </DialogContent>
    </Dialog>
  );
}
