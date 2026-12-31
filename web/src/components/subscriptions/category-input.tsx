"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { parseCategories } from "@/lib/subscriptions";

/**
 * Categories as text, separated by commas, with the user's other categories below as buttons
 * that add themselves, so the same category is spelled the same way everywhere.
 */
export function CategoryInput({
  id,
  value,
  onChange,
  known,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** The categories the user already has. */
  known: string[];
}) {
  const chosen = new Set(parseCategories(value).map((c) => c.toLowerCase()));
  const suggestions = known.filter((c) => !chosen.has(c.toLowerCase()));

  function add(category: string) {
    const current = parseCategories(value);
    onChange([...current, category].join(", "));
  }

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>Categories</Label>
      <Input
        id={id}
        className="h-9"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Separated by commas, such as Tech, News"
        autoComplete="off"
      />
      {suggestions.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {suggestions.map((category) => (
            <button
              key={category}
              type="button"
              onClick={() => add(category)}
              className="cursor-pointer rounded-full border px-2 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              + {category}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
