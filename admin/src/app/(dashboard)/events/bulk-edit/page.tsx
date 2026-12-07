import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { sharedValue, type SharedValue } from "@/lib/bulk-event-changes";
import { formatMunichDateTime, toMunichDatetimeLocal } from "@/lib/munich-time";
import { LineupEditor, loadLineup } from "../../event-groups/[id]/lineup-editor";
import { TicketLinkForm } from "../[id]/ticket-provider-manager";
import { bulkAddTicketLink } from "../actions";
import { loadEventFormOptions } from "../form-options";
import { BulkEditForm, type BulkFieldName } from "./bulk-edit-form";
import { BulkEventImageAdd } from "./bulk-event-image-add";

export const dynamic = "force-dynamic";

const SHARED_FIELDS: BulkFieldName[] = [
  "title", "subtitle", "description_de", "duration_minutes", "has_intermission", "venue_id", "venue_detail",
  "organizer_id", "price_min", "price_max", "is_free", "ticket_url", "remaining_tickets_status", "doors_info",
  "age_restriction", "discount_info", "presale_fee_info", "status",
];

const BOOLEAN_FIELDS = new Set<BulkFieldName>(["has_intermission", "is_free"]);

type BulkEvent = Record<BulkFieldName, string | number | boolean | null> & {
  id: string;
  slug: string;
  title: string;
  start_datetime: string;
  venues: { name: string } | null;
  event_genres: { genre_id: string }[];
};

export default async function BulkEditEventsPage({
  searchParams,
}: {
  searchParams: Promise<{ ids?: string }>;
}) {
  const { ids } = await searchParams;
  const requestedIds = [...new Set((ids ?? "").split(",").filter(Boolean))];

  const supabase = await createClient();
  const [{ data }, options] = await Promise.all([
    requestedIds.length > 0
      ? supabase
          .from("events")
          .select(`id, slug, start_datetime, ${SHARED_FIELDS.join(", ")}, venues(name), event_genres(genre_id)`)
          .in("id", requestedIds)
          .order("start_datetime", { ascending: true })
          .returns<BulkEvent[]>()
      : Promise.resolve({ data: [] as BulkEvent[] }),
    loadEventFormOptions(),
  ]);
  const events = data ?? [];

  if (events.length === 0) {
    return (
      <div className="p-8">
        <p className="text-sm text-neutral-500">
          Keine Veranstaltungen ausgewählt. <Link href="/events" className="underline">Zurück zur Liste</Link>.
        </p>
      </div>
    );
  }

  const eventIds = events.map((e) => e.id);
  const { workRows, participantRows } = await loadLineup(eventIds);
  const shared = Object.fromEntries(
    SHARED_FIELDS.map((field) => [field, sharedValue(events.map((e) => (BOOLEAN_FIELDS.has(field) ? Boolean(e[field]) : e[field])))]),
  ) as Record<BulkFieldName, SharedValue>;
  const genreCounts: Record<string, number> = {};
  for (const event of events) for (const g of event.event_genres) genreCounts[g.genre_id] = (genreCounts[g.genre_id] ?? 0) + 1;

  return (
    <div className="p-8">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold tracking-tight">{events.length} Veranstaltungen bearbeiten</h1>
        <Link href="/events" className="text-sm font-medium text-neutral-600 hover:text-neutral-900">
          ← Zurück
        </Link>
      </div>
      <p className="mt-1 max-w-2xl text-sm text-neutral-500">
        Vorbelegt ist, was bei allen Terminen gleich ist. Gespeichert werden nur Felder, die du änderst.
        Programm und Mitwirkende werden sofort übernommen.
      </p>

      <details className="mt-4 rounded-lg border border-neutral-200 bg-white p-3" open={events.length <= 8}>
        <summary className="cursor-pointer text-sm font-semibold text-neutral-900">Ausgewählte Termine</summary>
        <ul className="mt-2 flex flex-col gap-1 text-sm text-neutral-700">
          {events.map((e) => (
            <li key={e.id}>
              <Link href={`/events/${e.id}`} className="hover:underline">{e.title}</Link>
              <span className="text-neutral-400"> · {formatMunichDateTime(e.start_datetime)}</span>
            </li>
          ))}
        </ul>
      </details>

      <div className="mt-6">
        <BulkEditForm
          events={events.map((e) => ({
            id: e.id,
            title: e.title,
            slug: e.slug,
            startLocal: toMunichDatetimeLocal(e.start_datetime),
          }))}
          shared={shared}
          genreCounts={genreCounts}
          venues={options.venues}
          organizers={options.organizers}
          genres={options.genres}
        />
      </div>

      <div className="mt-10 border-t border-neutral-200 pt-2">
        <LineupEditor
          scope={eventIds}
          events={events.map((e) => ({
            id: e.id,
            label: `${formatMunichDateTime(e.start_datetime)} · ${e.title}${e.venues?.name ? ` · ${e.venues.name}` : ""}`,
          }))}
          workRows={workRows}
          participantRows={participantRows}
          headings={{ cast: "Mitwirkende", program: "Programm" }}
        />
      </div>

      <div className="mt-10 max-w-2xl border-t border-neutral-200 pt-6">
        <h2 className="text-sm font-semibold text-neutral-900">Weiteren Ticketanbieter ergänzen</h2>
        <TicketLinkForm submit={bulkAddTicketLink.bind(null, eventIds)} />
      </div>

      <div className="mt-10 border-t border-neutral-200 pt-6">
        <BulkEventImageAdd eventIds={eventIds} />
      </div>
    </div>
  );
}
