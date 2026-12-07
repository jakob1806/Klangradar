"use client";

import { useState } from "react";

/** Genres für mehrere Termine: „teilweise“ heißt, nur ein Teil der Auswahl hat
 * das Genre. Ein Klick setzt es bei allen, der nächste entfernt es bei allen.
 * Nicht angeklickte Genres bleiben je Termin unverändert. */
export function BulkGenrePicker({
  genres,
  counts,
  total,
}: {
  genres: { id: string; label_de: string }[];
  counts: Record<string, number>;
  total: number;
}) {
  const [target, setTarget] = useState<Record<string, boolean>>({});
  const [created, setCreated] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const needle = query.trim().toLocaleLowerCase("de");
  const exists = [...genres.map((g) => g.label_de), ...created].some((l) => l.toLocaleLowerCase("de") === needle);

  function toggle(id: string) {
    const count = counts[id] ?? 0;
    setTarget((current) => {
      const next = { ...current };
      const isOn = id in current ? current[id] : count === total;
      const wanted = !isOn;
      // Zurück auf den Ausgangszustand: keine Änderung mehr.
      if ((wanted && count === total) || (!wanted && count === 0)) delete next[id];
      else next[id] = wanted;
      return next;
    });
  }

  function create() {
    if (!needle || exists) return;
    setCreated((c) => [...c, query.trim()]);
    setQuery("");
  }

  return (
    <div className="rounded-2xl border border-black/[0.08] bg-white p-3 shadow-sm">
      {Object.entries(target).map(([id, on]) => (
        <input key={id} type="hidden" name={on ? "add_genre_ids" : "remove_genre_ids"} value={id} />
      ))}
      {created.map((label) => <input key={label} type="hidden" name="new_genres" value={label} />)}
      <div className="flex gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            create();
          }}
          placeholder="Genre suchen oder neu eingeben …"
          aria-label="Genre suchen"
          className="min-w-0 flex-1 rounded-xl border border-black/10 bg-neutral-50 px-3 py-2 text-sm outline-none focus:border-[#2D2A6E]"
        />
        {needle && !exists && (
          <button type="button" onClick={create} className="rounded-xl bg-[#2D2A6E] px-3 py-2 text-sm font-medium text-white">
            „{query.trim()}“ anlegen
          </button>
        )}
      </div>
      <div className="mt-3 flex max-h-44 flex-wrap gap-2 overflow-y-auto">
        {genres.filter((g) => !needle || g.label_de.toLocaleLowerCase("de").includes(needle)).map((genre) => {
          const count = counts[genre.id] ?? 0;
          const changed = genre.id in target;
          const on = changed ? target[genre.id] : count === total;
          const partial = !changed && count > 0 && count < total;
          return (
            <button
              key={genre.id}
              type="button"
              aria-pressed={partial ? "mixed" : on}
              onClick={() => toggle(genre.id)}
              className={`rounded-full px-3 py-1.5 text-sm transition-colors ${
                on ? "bg-[#2D2A6E] text-white" : partial ? "bg-[#ECEBFA] text-[#2D2A6E]" : "bg-black/[0.05] text-neutral-700 hover:bg-black/[0.09]"
              } ${changed && !on ? "line-through" : ""}`}
            >
              {on ? "✓ " : ""}{genre.label_de}{partial ? ` (${count}/${total})` : ""}
            </button>
          );
        })}
        {created.map((label) => (
          <button key={label} type="button" onClick={() => setCreated((c) => c.filter((l) => l !== label))} className="rounded-full bg-emerald-100 px-3 py-1.5 text-sm text-emerald-800">
            Neu: {label} ×
          </button>
        ))}
      </div>
    </div>
  );
}
