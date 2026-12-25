// Welche Adressen ohne Anmeldung erreichbar sind bzw. überhaupt existieren.
// Genutzt von proxy.ts, geprüft in public-routes.test.ts.

// "/einladung": Team-Einladungsseite — das Token ist der Zugang, Annehmen
// verlangt dort zusätzlich einen Login (siehe einladung/[token]).
const PUBLIC_PATHS = ["/login", "/auth/callback", "/no-access", "/impressum", "/datenschutz", "/nutzungsbedingungen", "/einladung", "/f/", "/e/"];

// Webhooks (Stripe) authentifizieren sich per Signatur, nicht per Login.
// Vorher leitete der Proxy sie auf /login um — Stripe folgt keinen
// Redirects, bezahlte Promotionen blieben dadurch auf "Zahlung ausstehend".
// "/.well-known/": Apple-App-Site-Association für Universal Links.
const MACHINE_PATHS = ["/api/webhooks/", "/api/cron/", "/api/calendar/", "/api/email/", "/.well-known/"];

// Dateien, die Suchmaschinen, Browser und Link-Vorschauen ohne Login brauchen.
// Bis Dezember 2026 leitete der Proxy sie auf /login um. Exakter Vergleich.
const MACHINE_FILES = new Set(["/robots.txt", "/sitemap.xml", "/icon.png", "/apple-icon.png", "/og.png", "/api/health", "/api/liess-zugang"]);

/** Erster Pfadteil aller geschützten Bereiche. Nur dafür da, Gästen bei
 * unbekannten Adressen eine 404-Seite statt des Logins zu zeigen: Fehlt hier
 * ein Bereich, sehen Gäste dort 404 – geöffnet wird dadurch nie etwas. */
export const PROTECTED_SECTIONS = new Set([
  "abos",
  "admin",
  "aliases",
  "attributes",
  "bekanntheit",
  "bio-research",
  "cancellations",
  "code-fix-tasks",
  "content-reports",
  "content-reports-native",
  "data-quality",
  "datenluecken",
  "duplicates",
  "editorial-collections",
  "eingang",
  "ensemble-families",
  "ensembles",
  "entity-candidates",
  "entity-claims",
  "entity-edit-suggestions",
  "entity-requests",
  "entity-trust",
  "event-groups",
  "event-promotions",
  "events",
  "festivals",
  "image-research",
  "invoice-settings",
  "knowledge-graph",
  "media",
  "moderation",
  "organizers",
  "partner",
  "persons",
  "plus",
  "promotion-preise",
  "qualitaetspruefung",
  "regions",
  "reports",
  "review-queue",
  "saalplaene",
  "source-health",
  "sources",
  "tags",
  "todos",
  "users",
  "venues",
  "veranstalter",
  "werkeinfuehrungen",
  "wichtig",
  "work-image-reuse",
  "works",
]);

export function isMachinePath(pathname: string): boolean {
  return MACHINE_FILES.has(pathname) || MACHINE_PATHS.some((path) => pathname.startsWith(path));
}

export function isPublicPath(pathname: string): boolean {
  // "/" braucht einen exakten Vergleich statt startsWith — sonst wäre
  // JEDER Pfad ("/events" etc.) über "/".startsWith("/") mit-öffentlich.
  return pathname === "/" || PUBLIC_PATHS.some((path) => pathname.startsWith(path));
}

export function isProtectedSection(pathname: string): boolean {
  return PROTECTED_SECTIONS.has(pathname.split("/")[1] ?? "");
}
