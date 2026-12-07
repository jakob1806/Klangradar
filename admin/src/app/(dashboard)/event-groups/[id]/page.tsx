import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { DeleteButton } from "@/components/delete-button";
import { removeEventFromGroup } from "../actions";
import { GroupImageUploader } from "./group-image-uploader";
import { EventFinder } from "./event-finder";
import { LineupEditor, loadLineup } from "./lineup-editor";
import { formatMunichDateTime } from "@/lib/munich-time";

function formatDate(iso: string) {
  return formatMunichDateTime(iso);
}

interface MemberEvent {
  id: string;
  title: string;
  start_datetime: string;
  venues: { name: string } | null;
}

export default async function EventGroupDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();

  const { data: group } = await supabase.from("programs").select("id, title").eq("id", id).maybeSingle();
  if (!group) notFound();

  const { data: members } = await supabase
    .from("events")
    .select("id, title, start_datetime, venues(name)")
    .eq("program_id", id)
    .order("start_datetime", { ascending: true })
    .returns<MemberEvent[]>();

  const memberIds = (members ?? []).map((e) => e.id);
  const checklistEvents = (members ?? []).map((e) => ({
    id: e.id,
    label: `${formatDate(e.start_datetime)}${e.venues?.name ? ` · ${e.venues.name}` : ""}`,
  }));

  // Nutzeranfrage: "in der Bearbeitungsansicht soll angezeigt werden, wenn
  // schon ein Bild für die Gruppe vorhanden ist, und auch welches" —
  // addGroupImage trägt dasselbe Bild bei JEDEM Mitgliedsevent an Position 0
  // ein (siehe actions.ts), es gibt keine eigene Gruppen-Bild-Spalte. Das
  // "aktuelle" Gruppenbild wird deshalb als die unter den Terminen häufigste
  // sourceUrl an Position 0 ermittelt — im Normalfall identisch bei allen,
  // die Abdeckungszahl macht aber sichtbar, falls z.B. ein neu hinzugefügter
  // Termin das Bild noch nicht hat.
  let groupImageUrl: string | null = null;
  let groupImageCoverage = 0;
  if (memberIds.length > 0) {
    const { data: topImages } = await supabase
      .from("images")
      .select("origin_id, source_url")
      .eq("origin_type", "event")
      .in("origin_id", memberIds)
      .eq("sort_order", 0)
      .in("license_status", ["confirmed_free", "confirmed_licensed"]);
    const counts = new Map<string, number>();
    for (const row of topImages ?? []) {
      if (!row.source_url) continue;
      counts.set(row.source_url, (counts.get(row.source_url) ?? 0) + 1);
    }
    const dominant = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (dominant) {
      groupImageUrl = dominant[0];
      groupImageCoverage = dominant[1];
    }
  }

  // Keine Komplettlisten von Werken/Personen/Ensembles/Events mehr laden
  // (PostgREST kappt bei 1000 Zeilen) – Auswahl läuft über Serversuche.
  const { workRows, participantRows } = await loadLineup(memberIds);

  const memberCount = memberIds.length;
  const participantCountByEvent = new Map<string, number>();
  for (const row of participantRows) {
    participantCountByEvent.set(row.event_id, (participantCountByEvent.get(row.event_id) ?? 0) + 1);
  }
  const venues = [...new Set((members ?? []).map((m) => m.venues?.name).filter(Boolean))];
  const firstDate = members?.[0]?.start_datetime;
  const lastDate = members?.[members.length - 1]?.start_datetime;
  return (
    <div className="p-8">
      <Link href="/event-groups" className="text-sm text-neutral-500 hover:text-neutral-700">
        ← Zurück zu Event-Gruppen
      </Link>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{group.title}</h1>
          <p className="mt-1 text-sm text-neutral-500">
            {memberCount} Termin{memberCount === 1 ? "" : "e"}
            {firstDate && ` · ${formatDate(firstDate)}${lastDate && lastDate !== firstDate ? ` bis ${formatDate(lastDate)}` : ""}`}
            {venues.length > 0 && ` · ${venues.join(", ")}`}
          </p>
          <p className="mt-1 max-w-2xl text-xs text-neutral-500">
            Eine Eventgruppe bündelt die Termine einer Produktion. Programm und Besetzung pflegst du hier einmal;
            sie gelten für alle Termine, außer du schränkst einen Eintrag über „Termine bearbeiten“ ein.
          </p>
        </div>
      </div>

      {/* 1. Termine */}
      <section className="mt-8">
        <h2 className="text-sm font-semibold text-neutral-900">1 · Termine</h2>
        <div className="mt-3 overflow-hidden rounded-lg border border-neutral-200 bg-white">
          {members?.length ? (
            <table className="w-full text-sm">
              <tbody>
                {members.map((e) => (
                  <tr key={e.id} className="border-t border-neutral-100 first:border-t-0">
                    <td className="whitespace-nowrap px-3 py-2">
                      <Link href={`/events/${e.id}`} className="font-medium text-neutral-900 hover:underline">
                        {formatDate(e.start_datetime)}
                      </Link>
                    </td>
                    <td className="px-3 py-2 text-neutral-600">{e.title}</td>
                    <td className="px-3 py-2 text-neutral-500">{e.venues?.name ?? "–"}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs text-neutral-400">
                      {participantCountByEvent.get(e.id) ?? 0} Mitwirkende
                    </td>
                    <td className="px-3 py-2 text-right">
                      <DeleteButton
                        action={removeEventFromGroup.bind(null, id, e.id)}
                        confirmMessage="Diesen Termin aus der Gruppe entfernen? Das Event selbst bleibt erhalten."
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="px-3 py-6 text-center text-sm text-neutral-400">Keine Termine mehr in dieser Gruppe.</p>
          )}
        </div>
        <details className="mt-3" open={memberCount < 2}>
          <summary className="cursor-pointer text-sm font-medium text-[#2D2A6E]">+ Weitere Termine hinzufügen</summary>
          <div className="mt-3">
            <EventFinder groupId={id} />
          </div>
        </details>
      </section>

      <LineupEditor
        scope={id}
        events={checklistEvents}
        workRows={workRows}
        participantRows={participantRows}
        headings={{ cast: "2 · Besetzung", program: "3 · Programm" }}
        programFooter={
          <div className="mt-8">
            <h2 className="text-sm font-semibold text-neutral-900">Bild</h2>
            <div className="mt-3">
              <GroupImageUploader
                groupId={id}
                currentImageUrl={groupImageUrl}
                coverage={groupImageCoverage}
                memberCount={memberCount}
              />
            </div>
          </div>
        }
      />
    </div>
  );
}
