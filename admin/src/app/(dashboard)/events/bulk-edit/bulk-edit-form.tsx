"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Select, TextArea, TextInput } from "@/components/form-fields";
import { SubmitButton } from "@/components/submit-button";
import type { SharedValue } from "@/lib/bulk-event-changes";
import { bulkUpdateEvents } from "../actions";
import { STATUS_OPTIONS, TICKET_STATUS_OPTIONS } from "../event-options";
import { BulkGenrePicker } from "./bulk-genre-picker";

const MIXED_LABEL = "Verschiedene Werte";
const YES_NO = [
  { value: "true", label: "Ja" },
  { value: "false", label: "Nein" },
];

export type BulkFieldName =
  | "title" | "subtitle" | "description_de" | "duration_minutes" | "has_intermission" | "venue_id" | "venue_detail"
  | "organizer_id" | "price_min" | "price_max" | "is_free" | "ticket_url" | "remaining_tickets_status" | "doors_info"
  | "age_restriction" | "discount_info" | "presale_fee_info" | "status";

export interface BulkEventRow {
  id: string;
  title: string;
  slug: string;
  startLocal: string;
}

/** Ein Feld der Mehrfachbearbeitung: zeigt den gemeinsamen Wert aller Termine
 * oder „Verschiedene Werte“. Erst eine Änderung markiert das Feld (apply_…),
 * nur markierte Felder werden geschrieben. */
function BulkField({
  name,
  label,
  shared,
  clearable = true,
  children,
}: {
  name: BulkFieldName;
  label: string;
  shared: SharedValue;
  clearable?: boolean;
  children: (control: { name: string; value: string; placeholder?: string; onChange: (value: string) => void }) => React.ReactNode;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const changed = draft !== null && (shared.mixed || draft !== shared.value);

  return (
    <div className={`flex flex-col gap-1.5 border-l-2 pl-3 ${changed ? "border-[#2D2A6E]" : "border-transparent"}`}>
      {changed && <input type="hidden" name={`apply_${name}`} value="on" />}
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={`bulk-${name}`} className="type-label !text-neutral-600">{label}</label>
        {changed ? (
          <button type="button" onClick={() => setDraft(null)} className="text-xs text-neutral-500 hover:text-neutral-900">
            {draft === "" ? "Wird geleert · " : ""}Zurücksetzen
          </button>
        ) : (
          shared.mixed && clearable && (
            <button type="button" onClick={() => setDraft("")} className="text-xs text-neutral-400 hover:text-neutral-800">
              Bei allen leeren
            </button>
          )
        )}
      </div>
      {children({
        name,
        value: draft ?? shared.value,
        placeholder: shared.mixed && !changed ? MIXED_LABEL : undefined,
        onChange: setDraft,
      })}
    </div>
  );
}

export function BulkEditForm({
  events,
  shared,
  genreCounts,
  venues,
  organizers,
  genres,
}: {
  events: BulkEventRow[];
  shared: Record<BulkFieldName, SharedValue>;
  genreCounts: Record<string, number>;
  venues: { id: string; name: string }[];
  organizers: { id: string; name: string }[];
  genres: { id: string; label_de: string }[];
}) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function action(formData: FormData) {
    setError(null);
    setMessage(null);
    const result = await bulkUpdateEvents(events.map((e) => e.id), formData);
    if (result.error) setError(result.error);
    else setMessage(`${result.updated} Veranstaltung${result.updated === 1 ? "" : "en"} aktualisiert.`);
    router.refresh();
  }

  const input = (
    name: BulkFieldName,
    label: string,
    props: React.InputHTMLAttributes<HTMLInputElement> = {},
    clearable = true,
  ) => (
    <BulkField name={name} label={label} shared={shared[name]} clearable={clearable}>
      {(c) => (
        <TextInput
          {...props}
          id={`bulk-${name}`}
          name={c.name}
          value={c.value}
          placeholder={c.placeholder ?? props.placeholder}
          onChange={(e) => c.onChange(e.target.value)}
          className="w-full"
        />
      )}
    </BulkField>
  );

  // emptyLabel: Beschriftung des leeren Werts; ohne sie ist das Feld Pflicht.
  const select = (name: BulkFieldName, label: string, options: { value: string; label: string }[], emptyLabel?: string) => (
    <BulkField name={name} label={label} shared={shared[name]} clearable={emptyLabel !== undefined}>
      {(c) => (
        <Select
          id={`bulk-${name}`}
          name={c.name}
          value={c.placeholder ? "__mixed" : c.value}
          onChange={(e) => c.onChange(e.target.value)}
          className="w-full"
        >
          {c.placeholder && <option value="__mixed" disabled>{MIXED_LABEL}</option>}
          {emptyLabel !== undefined && <option value="">{emptyLabel}</option>}
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </Select>
      )}
    </BulkField>
  );

  return (
    <form action={action} className="flex max-w-2xl flex-col gap-4">
      {/* Neuer Schlüssel nach dem Speichern: Felder starten wieder unverändert. */}
      <div key={JSON.stringify(shared)} className="flex flex-col gap-4">
        {input("title", "Titel", {}, false)}
        {input("subtitle", "Untertitel")}
        <BulkField name="description_de" label="Beschreibung" shared={shared.description_de}>
          {(c) => (
            <TextArea
              id="bulk-description_de"
              name={c.name}
              rows={4}
              value={c.value}
              placeholder={c.placeholder}
              onChange={(e) => c.onChange(e.target.value)}
              className="w-full"
            />
          )}
        </BulkField>

        <div className="grid grid-cols-2 gap-4">
          {input("duration_minutes", "Dauer (Minuten)", { type: "number", min: 0 })}
          {select("has_intermission", "Mit Pause", YES_NO)}
          {select("venue_id", "Venue", venues.map((v) => ({ value: v.id, label: v.name })))}
          {input("venue_detail", "Saal / Bühne", { placeholder: "z. B. Probebühne" })}
          {select("organizer_id", "Veranstalter", organizers.map((o) => ({ value: o.id, label: o.name })), "—")}
          {select("status", "Status", STATUS_OPTIONS)}
        </div>

        <div className="flex flex-col gap-1.5 pl-3">
          <span className="type-label !text-neutral-600">Genres</span>
          <BulkGenrePicker key={JSON.stringify(genreCounts)} genres={genres} counts={genreCounts} total={events.length} />
        </div>

        <div className="grid grid-cols-2 gap-4">
          {input("price_min", "Preis von (€)", { type: "number", step: "0.01", min: 0 })}
          {input("price_max", "Preis bis (€)", { type: "number", step: "0.01", min: 0 })}
          {select("is_free", "Kostenlos", YES_NO)}
          {select("remaining_tickets_status", "Ticket-Status", TICKET_STATUS_OPTIONS.filter((o) => o.value), "— (unbekannt)")}
        </div>
        {input("ticket_url", "Ticket-Link", { type: "url" })}
        <div className="grid grid-cols-2 gap-4">
          {input("doors_info", "Einlass", { placeholder: "z.B. Einlass 19:00 Uhr" })}
          {input("age_restriction", "Altersbeschränkung", { placeholder: "z.B. ab 6 Jahren" })}
          {input("discount_info", "Ermäßigung", { placeholder: "z.B. Schüler/Studierende 50%" })}
          {input("presale_fee_info", "Vorverkaufsgebühr", { placeholder: "z.B. zzgl. VVK-Gebühr" })}
        </div>

        <details className="rounded-lg border border-neutral-200 bg-white p-3">
          <summary className="cursor-pointer text-sm font-semibold text-neutral-900">Beginn und Slug je Termin</summary>
          <div className="mt-3 flex flex-col gap-3">
            {events.map((event) => <PerEventRow key={`${event.id}:${event.startLocal}:${event.slug}`} event={event} />)}
          </div>
        </details>
      </div>

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {message && <p role="status" className="text-sm text-emerald-700">{message}</p>}

      <div className="mt-2">
        <SubmitButton pendingLabel="Speichere…">
          Änderungen bei {events.length} Veranstaltung{events.length === 1 ? "" : "en"} speichern
        </SubmitButton>
      </div>
    </form>
  );
}

/** Felder ohne Änderung bekommen keinen Namen und werden nicht mitgeschickt. */
function PerEventRow({ event }: { event: BulkEventRow }) {
  const [start, setStart] = useState(event.startLocal);
  const [slug, setSlug] = useState(event.slug);
  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-2 text-sm">
      <span className="col-span-2 truncate text-neutral-700">{event.title}</span>
      <TextInput
        aria-label={`Slug von ${event.title}`}
        name={slug !== event.slug ? `slug_${event.id}` : undefined}
        value={slug}
        required
        onChange={(e) => setSlug(e.target.value)}
      />
      <TextInput
        aria-label={`Beginn von ${event.title}`}
        type="datetime-local"
        name={start !== event.startLocal ? `start_${event.id}` : undefined}
        value={start}
        required
        onChange={(e) => setStart(e.target.value)}
      />
    </div>
  );
}
