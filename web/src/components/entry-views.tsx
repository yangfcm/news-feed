import { EntryCard } from "@/components/entry-card";
import { FilteredEntry } from "@/components/entry-filters";
import { EntryRow } from "@/components/entry-row";
import { EntryTile } from "@/components/entry-tile";
import { ViewPanel } from "@/components/view-panel";
import { Card } from "@/components/ui/card";
import type { Item } from "@/lib/items";
import type { ViewScope } from "@/lib/view";

/** The items in each of the three views; ViewPanel shows the current one. */
export function EntryViews({
  scope,
  items,
  eager = 0,
  filtered = false,
}: {
  scope: ViewScope;
  items: Item[];
  /** How many of the first items load their images eagerly. */
  eager?: number;
  /** Hide items the sidebar filters out; needs EntryFilterProvider. */
  filtered?: boolean;
}) {
  const each = (render: (item: Item, i: number) => React.ReactNode) =>
    items.map((item, i) =>
      filtered ? (
        <FilteredEntry key={item.id} id={item.id}>
          {render(item, i)}
        </FilteredEntry>
      ) : (
        <div key={item.id}>{render(item, i)}</div>
      ),
    );

  return (
    <>
      <ViewPanel scope={scope} view="article" className="flex flex-col gap-6">
        {each((item, i) => (
          <EntryCard item={item} eager={i < eager} />
        ))}
      </ViewPanel>
      <ViewPanel scope={scope} view="card" className="@container">
        <div className="grid grid-cols-1 gap-4 @sm:grid-cols-2 @2xl:grid-cols-3 @4xl:grid-cols-4">
          {each((item, i) => (
            <EntryTile item={item} eager={i < eager} />
          ))}
        </div>
      </ViewPanel>
      <ViewPanel scope={scope} view="list">
        <Card className="py-0">
          {/* Gaps over a border-coloured background, so rows hidden by the filters leave no extra line. */}
          <div className="flex flex-col gap-px bg-border">{each((item) => <EntryRow item={item} />)}</div>
        </Card>
      </ViewPanel>
    </>
  );
}
