export const STATUS_OPTIONS = [
  { value: "scheduled", label: "Geplant" },
  { value: "sold_out", label: "Ausverkauft" },
  { value: "cancelled", label: "Abgesagt" },
  { value: "postponed", label: "Verschoben" },
  { value: "draft", label: "Entwurf (nicht öffentlich)" },
];

// Muss zum Check-Constraint events_remaining_tickets_status_check passen
// (20260904000001_event_ticket_details.sql).
export const TICKET_STATUS_OPTIONS = [
  { value: "", label: "— (unbekannt)" },
  { value: "available", label: "Verfügbar" },
  { value: "few_left", label: "Nur noch wenige" },
  { value: "sold_out", label: "Ausverkauft" },
  { value: "box_office_only", label: "Nur Abendkasse" },
];
