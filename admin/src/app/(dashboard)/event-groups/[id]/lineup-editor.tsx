// Besetzung und Programm für mehrere Termine auf einmal. Gemeinsamer Baustein
// der Eventgruppen-Seite und der Mehrfachbearbeitung (/events/bulk-edit).

import { TextInput } from "@/components/form-fields";
import { SubmitButton } from "@/components/submit-button";
import { DeleteButton } from "@/components/delete-button";
import { createClient } from "@/lib/supabase/server";
import { MoveButtons } from "../../events/[id]/program/move-buttons";
import { EntitySearch } from "../../events/[id]/program/entity-search";
import { EventChecklist, type ChecklistEvent } from "./event-checklist";
import { GroupParticipantImporter } from "./group-participant-importer";
import { MembershipEditor } from "./membership-editor";
import { ParticipantBulkAdder } from "./participant-bulk-adder";
import {
  addExistingWorkToGroup,
  alignGroupLineup,
  copyLineupFromEvent,
  createEnsembleAndAddToGroup,
  createPersonAndAddToGroup,
  createWorkAndAddToGroup,
  moveWorkInGroup,
  removeParticipantFromGroup,
  removeWorkFromGroup,
  setParticipantEventMembership,
  setParticipantRoleInGroup,
  setWorkEventMembership,
  type LineupScope,
} from "./actions";

const ROLE_LABEL: Record<string, string> = {
  komponist: "Komponist:in",
  dirigent: "Dirigent:in",
  solist: "Solist:in",
  chorleiter: "Chorleiter:in",
  moderator: "Moderator:in",
};

export interface ProgramWorkRow {
  event_id: string;
  work_id: string;
  position: number;
  after_intermission: boolean;
  works: { title: string; catalog_number: string | null; composer: { full_name: string } | null } | null;
}

export interface ParticipantRow {
  event_id: string;
  person_id: string | null;
  ensemble_id: string | null;
  role: string | null;
  role_label: string | null;
  persons: { full_name: string } | null;
  ensembles: { name: string } | null;
}

/** Lädt Programm und Besetzung in Paketen: PostgREST liefert höchstens 1000
 * Zeilen, große Auswahlen hätten sonst stillschweigend Lücken. */
export async function loadLineup(eventIds: string[]): Promise<{ workRows: ProgramWorkRow[]; participantRows: ParticipantRow[] }> {
  const supabase = await createClient();
  const workRows: ProgramWorkRow[] = [];
  const participantRows: ParticipantRow[] = [];
  for (let i = 0; i < eventIds.length; i += 15) {
    const ids = eventIds.slice(i, i + 15);
    const [works, participants] = await Promise.all([
      supabase
        .from("event_works")
        .select("event_id, work_id, position, after_intermission, works(title, catalog_number, composer:persons(full_name))")
        .in("event_id", ids)
        .order("position", { ascending: true })
        .returns<ProgramWorkRow[]>(),
      supabase
        .from("event_participants")
        .select("event_id, person_id, ensemble_id, role, role_label, persons(full_name), ensembles(name)")
        .in("event_id", ids)
        .returns<ParticipantRow[]>(),
    ]);
    if (works.error) throw new Error(works.error.message);
    if (participants.error) throw new Error(participants.error.message);
    workRows.push(...works.data);
    participantRows.push(...participants.data);
  }
  workRows.sort((a, b) => a.position - b.position);
  return { workRows, participantRows };
}

export function LineupEditor({
  scope,
  events,
  workRows,
  participantRows,
  headings = { cast: "Besetzung", program: "Programm" },
  programFooter,
}: {
  scope: LineupScope;
  events: ChecklistEvent[];
  workRows: ProgramWorkRow[];
  participantRows: ParticipantRow[];
  headings?: { cast: string; program: string };
  programFooter?: React.ReactNode;
}) {
  const memberCount = events.length;
  const allMemberIdsSet = new Set(events.map((e) => e.id));
  const participantCountByEvent = new Map<string, number>();
  for (const row of participantRows) {
    participantCountByEvent.set(row.event_id, (participantCountByEvent.get(row.event_id) ?? 0) + 1);
  }

  // Werke/Mitwirkende sind über die Broadcast-Actions eigentlich auf allen
  // Mitgliedsevents identisch — dedupliziert dargestellt, mit Hinweis und
  // Bearbeiten-Möglichkeit, falls ein Event (noch) abweicht.
  const workMap = new Map<
    string,
    { work: ProgramWorkRow["works"]; afterIntermission: boolean; eventIds: Set<string> }
  >();
  for (const row of workRows) {
    const existing = workMap.get(row.work_id);
    if (existing) existing.eventIds.add(row.event_id);
    else
      workMap.set(row.work_id, {
        work: row.works,
        afterIntermission: row.after_intermission,
        eventIds: new Set([row.event_id]),
      });
  }

  const participantMap = new Map<
    string,
    {
      label: string;
      role: string | null;
      roleLabel: string | null;
      personId: string | null;
      ensembleId: string | null;
      eventIds: Set<string>;
      mixedRoles: boolean;
    }
  >();
  for (const row of participantRows) {
    const key = row.person_id ?? `ensemble:${row.ensemble_id}`;
    const existing = participantMap.get(key);
    if (existing) {
      existing.eventIds.add(row.event_id);
      if (existing.roleLabel !== row.role_label || existing.role !== row.role) existing.mixedRoles = true;
    } else
      participantMap.set(key, {
        label: row.persons?.full_name ?? row.ensembles?.name ?? "?",
        role: row.role,
        roleLabel: row.role_label,
        personId: row.person_id,
        ensembleId: row.ensemble_id,
        eventIds: new Set([row.event_id]),
        mixedRoles: false,
      });
  }

  const partialEntries =
    [...workMap.values()].filter((w) => w.eventIds.size < memberCount).length +
    [...participantMap.values()].filter((p) => p.eventIds.size < memberCount).length;
  const roleSuggestions = [
    ...new Set([
      ...[...participantMap.values()].map((p) => p.roleLabel).filter((r): r is string => !!r),
      "Musikalische Leitung", "Inszenierung", "Dirigent:in", "Sopran", "Mezzosopran", "Alt", "Tenor", "Bariton", "Bass",
      "Violine", "Viola", "Violoncello", "Klavier", "Orchester", "Chor",
    ]),
  ];

  return (
    <>
      {/* Nur für Gruppen: bei freier Auswahl können fremde Konzerte dabei sein. */}
      {typeof scope === "string" && partialEntries > 0 && memberCount > 1 && (
        <form action={alignGroupLineup.bind(null, scope)} className="mt-6 flex flex-wrap items-center gap-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
          <p className="text-amber-800">
            {partialEntries} Eintr{partialEntries === 1 ? "ag gilt" : "äge gelten"} nur für einen Teil der Termine.
          </p>
          <SubmitButton>Alles auf alle Termine übertragen</SubmitButton>
        </form>
      )}
      <div className="mt-6 grid gap-10 lg:grid-cols-2">
        {/* 2. Besetzung */}
        <section>
          <h2 className="text-sm font-semibold text-neutral-900">{headings.cast} ({participantMap.size})</h2>

          <ul className="mt-3 flex flex-col gap-2">
            {participantMap.size > 0 ? (
              Array.from(participantMap.entries()).map(([key, entry]) => (
                <li key={key} className="rounded-md border border-neutral-200 bg-white px-3 py-2 text-sm">
                  <div className="flex items-center gap-2">
                    <span className="w-40 shrink-0 truncate font-medium text-neutral-900" title={entry.label}>{entry.label}</span>
                    <form action={setParticipantRoleInGroup.bind(null, scope, entry.personId, entry.ensembleId)} className="flex min-w-0 flex-1 items-center gap-1">
                      <input
                        name="role_label"
                        defaultValue={entry.mixedRoles ? "" : entry.roleLabel ?? (entry.role ? ROLE_LABEL[entry.role] ?? entry.role : "")}
                        placeholder={entry.mixedRoles ? "Verschiedene Rollen" : "Rolle"}
                        required={entry.mixedRoles}
                        list="group-role-suggestions"
                        maxLength={160}
                        aria-label={`Rolle von ${entry.label}`}
                        className="min-w-0 flex-1 border border-transparent bg-transparent px-1 py-0.5 text-sm text-neutral-600 hover:border-neutral-200 focus:border-neutral-300 focus:bg-white"
                      />
                      <button type="submit" className="text-xs text-neutral-400 hover:text-neutral-800">Speichern</button>
                    </form>
                    <DeleteButton
                      action={removeParticipantFromGroup.bind(null, scope, entry.personId, entry.ensembleId)}
                      confirmMessage="Mitwirkende:n aus allen Terminen entfernen?"
                    />
                  </div>
                  <div className="mt-1 flex items-center gap-3">
                    {entry.eventIds.size < memberCount && (
                      <span className="text-[10px] font-medium uppercase text-amber-600">
                        nur {entry.eventIds.size}/{memberCount} Termine
                      </span>
                    )}
                    <MembershipEditor
                      events={events}
                      checkedIds={new Set([...entry.eventIds].filter((eid) => allMemberIdsSet.has(eid)))}
                      onSave={setParticipantEventMembership.bind(null, scope, entry.personId, entry.ensembleId, entry.roleLabel, entry.role)}
                    />
                  </div>
                </li>
              ))
            ) : (
              <li className="rounded-md border border-dashed border-neutral-300 px-3 py-6 text-center text-sm text-neutral-400">
                Noch keine Mitwirkenden erfasst.
              </li>
            )}
          </ul>
          <datalist id="group-role-suggestions">
            {roleSuggestions.map((label) => <option key={label} value={label} />)}
          </datalist>

          <div className="mt-6 flex flex-col gap-4">
            <ParticipantBulkAdder scope={scope} events={events} roleSuggestions={roleSuggestions} />

            {memberCount > 1 && (
              <form action={copyLineupFromEvent.bind(null, scope)} className="flex flex-col gap-2 rounded-lg border border-neutral-200 bg-white p-4">
                <p className="text-sm font-semibold text-neutral-900">Besetzung von einem Termin übernehmen</p>
                <p className="text-xs text-neutral-500">
                  Praktisch, wenn ein Termin schon vollständig importiert ist: dessen Besetzung kommt zu allen anderen Terminen.
                </p>
                <select name="source_event_id" required defaultValue="" className="border border-neutral-300 bg-white px-3 py-2 text-sm">
                  <option value="" disabled>Termin wählen …</option>
                  {events.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label} · {participantCountByEvent.get(m.id) ?? 0} Mitwirkende
                    </option>
                  ))}
                </select>
                <label className="flex items-center gap-2 text-xs text-neutral-600">
                  <input type="checkbox" name="with_works" defaultChecked />
                  Programm ebenfalls übernehmen
                </label>
                <SubmitButton>Übernehmen</SubmitButton>
              </form>
            )}

            <details className="rounded-lg border border-neutral-200 bg-white p-4">
              <summary className="cursor-pointer text-sm font-semibold text-neutral-900">Besetzung aus Text einlesen (KI)</summary>
              <div className="mt-3">
                <GroupParticipantImporter scope={scope} events={events} checkedIds={allMemberIdsSet} />
              </div>
            </details>

            <details className="rounded-lg border border-neutral-200 bg-white p-4">
              <summary className="cursor-pointer text-sm font-semibold text-neutral-900">Neue Person oder neues Ensemble anlegen</summary>
              <div className="mt-3 flex flex-col gap-4">
                <form action={createPersonAndAddToGroup.bind(null, scope)} className="flex flex-col gap-2">
                  <p className="text-xs font-medium text-neutral-600">Neue Person</p>
                  <TextInput name="full_name" placeholder="Vollständiger Name" required />
                  <TextInput name="role_label" placeholder="Rolle (optional)" maxLength={160} list="group-role-suggestions" />
                  <EventChecklist events={events} checkedIds={allMemberIdsSet} />
                  <SubmitButton>Anlegen & hinzufügen</SubmitButton>
                </form>
                <hr className="border-neutral-200" />
                <form action={createEnsembleAndAddToGroup.bind(null, scope)} className="flex flex-col gap-2">
                  <p className="text-xs font-medium text-neutral-600">Neues Ensemble</p>
                  <TextInput name="name" placeholder="Name" required />
                  <TextInput name="role_label" placeholder="Funktion (optional)" maxLength={160} list="group-role-suggestions" />
                  <EventChecklist events={events} checkedIds={allMemberIdsSet} />
                  <SubmitButton>Anlegen & hinzufügen</SubmitButton>
                </form>
              </div>
            </details>
          </div>
        </section>

        {/* 3. Programm */}
        <section>
          <h2 className="text-sm font-semibold text-neutral-900">{headings.program} ({workMap.size})</h2>

          <ol className="mt-3 flex flex-col gap-2">
            {workMap.size > 0 ? (
              Array.from(workMap.entries()).map(([workId, entry], index, arr) => (
                <li key={workId} className="rounded-md border border-neutral-200 bg-white px-3 py-2 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <MoveButtons
                      onMoveUp={moveWorkInGroup.bind(null, scope, workId, arr[index - 1]?.[0] ?? workId)}
                      onMoveDown={moveWorkInGroup.bind(null, scope, workId, arr[index + 1]?.[0] ?? workId)}
                      disableUp={index === 0}
                      disableDown={index === arr.length - 1}
                    />
                    <span className="flex-1">
                      {entry.afterIntermission && (
                        <span className="mr-2 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium uppercase text-amber-700">
                          nach Pause
                        </span>
                      )}
                      <span className="font-medium text-neutral-900">{entry.work?.title}</span>
                      {entry.work?.composer && <span className="text-neutral-500"> — {entry.work.composer.full_name}</span>}
                      {entry.work?.catalog_number && <span className="text-neutral-400"> ({entry.work.catalog_number})</span>}
                      {entry.eventIds.size < memberCount && (
                        <span className="ml-2 text-[10px] font-medium uppercase text-amber-600">
                          nur {entry.eventIds.size}/{memberCount} Termine
                        </span>
                      )}
                    </span>
                    <DeleteButton
                      action={removeWorkFromGroup.bind(null, scope, workId)}
                      confirmMessage="Werk aus dem Programm aller Termine entfernen?"
                    />
                  </div>
                  <MembershipEditor
                    events={events}
                    checkedIds={new Set([...entry.eventIds].filter((eid) => allMemberIdsSet.has(eid)))}
                    onSave={setWorkEventMembership.bind(null, scope, workId)}
                  />
                </li>
              ))
            ) : (
              <li className="rounded-md border border-dashed border-neutral-300 px-3 py-6 text-center text-sm text-neutral-400">
                Noch keine Werke im Programm.
              </li>
            )}
          </ol>

          <div className="mt-6 flex flex-col gap-4 rounded-lg border border-neutral-200 bg-white p-4">
            <form action={addExistingWorkToGroup.bind(null, scope)} className="flex flex-col gap-2">
              <p className="text-sm font-semibold text-neutral-900">Werk hinzufügen</p>
              <EntitySearch kind="work" name="work_id" placeholder="Werk suchen …" required />
              <label className="flex items-center gap-2 text-xs text-neutral-600">
                <input type="checkbox" name="after_intermission" />
                Nach der Pause
              </label>
              <details>
                <summary className="cursor-pointer text-xs font-medium text-neutral-500">Nur bei bestimmten Terminen …</summary>
                <div className="mt-2"><EventChecklist events={events} checkedIds={allMemberIdsSet} /></div>
              </details>
              <SubmitButton>Hinzufügen</SubmitButton>
            </form>

            <details>
              <summary className="cursor-pointer text-xs font-medium text-neutral-600">Werk fehlt? Neu anlegen …</summary>
              <form action={createWorkAndAddToGroup.bind(null, scope)} className="mt-2 flex flex-col gap-2">
                <TextInput name="title" placeholder="Titel" required />
                <EntitySearch kind="person" name="composer_id" placeholder="Komponist:in suchen (optional) …" />
                <TextInput name="catalog_number" placeholder="Werkverzeichnis-Nr. (optional, z. B. BWV 244)" />
                <label className="flex items-center gap-2 text-xs text-neutral-600">
                  <input type="checkbox" name="after_intermission_new" />
                  Nach der Pause
                </label>
                <EventChecklist events={events} checkedIds={allMemberIdsSet} />
                <SubmitButton>Anlegen & hinzufügen</SubmitButton>
              </form>
            </details>
          </div>

          {programFooter}
        </section>
      </div>
    </>
  );
}
