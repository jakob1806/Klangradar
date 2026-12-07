import { munichLocalToISOString } from "./munich-time";

/** Gemeinsamer Wert eines Felds über mehrere Termine. `mixed` heißt: die
 * Termine unterscheiden sich, das Formular zeigt „Verschiedene Werte“. */
export type SharedValue = { mixed: boolean; value: string };

export function sharedValue(values: (string | number | boolean | null | undefined)[]): SharedValue {
  const normalized = values.map((v) => (v === null || v === undefined ? "" : String(v)));
  const mixed = new Set(normalized).size > 1;
  return { mixed, value: mixed ? "" : normalized[0] ?? "" };
}

const TEXT_FIELDS = [
  "subtitle", "description_de", "venue_detail", "organizer_id", "ticket_url", "remaining_tickets_status",
  "doors_info", "age_restriction", "discount_info", "presale_fee_info",
] as const;
const NUMBER_FIELDS = ["duration_minutes", "price_min", "price_max"] as const;
const BOOLEAN_FIELDS = ["has_intermission", "is_free"] as const;
/** Pflichtfelder: dürfen geändert, aber nicht geleert werden. */
const REQUIRED_FIELDS = { title: "Titel", venue_id: "Venue", status: "Status" } as const;

/** Liest nur tatsächlich geänderte Felder aus dem Formular (apply_<feld>). */
export function readBulkChanges(eventIds: string[], formData: FormData) {
  const applied = (field: string) => formData.get(`apply_${field}`) === "on";
  const text = (field: string) => String(formData.get(field) ?? "").trim();
  const patch: Record<string, string | number | boolean | null> = {};

  for (const field of TEXT_FIELDS) if (applied(field)) patch[field] = text(field) || null;
  for (const field of NUMBER_FIELDS) {
    if (!applied(field)) continue;
    const value = text(field) ? Number(text(field)) : null;
    if (value !== null && !Number.isFinite(value)) throw new Error(`Ungültige Zahl: ${text(field)}`);
    patch[field] = value;
  }
  for (const field of BOOLEAN_FIELDS) {
    if (!applied(field)) continue;
    if (text(field) !== "true" && text(field) !== "false") continue; // „Verschieden“ gewählt
    patch[field] = text(field) === "true";
  }
  for (const [field, label] of Object.entries(REQUIRED_FIELDS)) {
    if (!applied(field)) continue;
    if (!text(field)) throw new Error(`${label} darf nicht leer sein.`);
    patch[field] = text(field);
  }

  const perEvent = new Map<string, { start_datetime?: string; slug?: string }>();
  for (const id of eventIds) {
    const values: { start_datetime?: string; slug?: string } = {};
    const start = formData.get(`start_${id}`);
    if (start !== null) {
      if (!String(start)) throw new Error("Der Beginn darf nicht leer sein.");
      values.start_datetime = munichLocalToISOString(String(start));
    }
    const slug = formData.get(`slug_${id}`);
    if (slug !== null) {
      if (!String(slug).trim()) throw new Error("Der Slug darf nicht leer sein.");
      values.slug = String(slug).trim();
    }
    if (Object.keys(values).length > 0) perEvent.set(id, values);
  }

  return {
    patch,
    perEvent,
    addGenreIds: formData.getAll("add_genre_ids").map(String),
    removeGenreIds: formData.getAll("remove_genre_ids").map(String),
    newGenres: formData.getAll("new_genres").map((v) => String(v).trim()).filter(Boolean),
  };
}
