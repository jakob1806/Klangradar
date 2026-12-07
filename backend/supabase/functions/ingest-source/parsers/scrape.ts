// Generischer HTML-Scraping-Connector — für Quellen ohne Schema.org/iCal/RSS.
// sources.config (jsonb) hält die pro-Site-Selektoren, siehe ScrapeConfig
// unten; kein Code-Deploy nötig, um eine neue Scrape-Quelle anzubinden,
// nur eine neue config auf der sources-Zeile (config-getriebene
// "Selektoren" war schon in der ursprünglichen Schema-Doku für sources.config
// vorgesehen, siehe docs/02-database-schema.md §8).
//
// ACHTUNG (bewusste Produktentscheidung, nicht mein Vorschlag): docs/06-mvp-
// plan.md und docs/07-roadmap.md hatten Web-Scraping ausdrücklich auf "nach
// rechtlicher Einzelprüfung je Quelle" verschoben (Roadmap Phase 4). Dieser
// Connector existiert auf expliziten Wunsch, der diese Verschiebung bewusst
// umgeht — nicht meine Einschätzung, dass die rechtliche Prüfung entfallen
// kann. Als Mindest-Sorgfalt: robots.txt wird vor jedem Fetch geprüft (siehe
// index.ts), ein identifizierender User-Agent wird gesendet, keine hohe
// Crawl-Rate (ein Request pro Lauf).

import { parseHTML } from "npm:linkedom@0.18.4";
import type { ParseResult, RawEvent } from "../types.ts";

export interface ScrapeConfig {
  /** Separate stabile Quell-ID, wenn die sichtbare Detail-URL mehrere
   * Aufführungstermine bündelt. Ohne Angabe bleibt die Detail-URL die ID. */
  externalIdSelector?: string;
  externalIdAttribute?: string;
  /** Hängt den Termin an die ID an ("…#2026-12-08T19:00"). Nötig, wenn eine
   * Detail-URL mehrere Aufführungen bündelt und kein eigenes ID-Element
   * existiert (concerti.de, in-muenchen.de) — sonst überschreiben sich die
   * Termine gegenseitig. */
  externalIdWithDate?: boolean;
  /** Wiederverwendet das zuletzt gelesene Datum für unmittelbar folgende
   * Karten desselben Tages, wenn der Kalender das Datum nur an der ersten
   * Karte einer Tagesgruppe ausgibt. */
  dateCarryForward?: boolean;
  /** Monatsseiten, die am Termin nur den Tag zeigen (oper-frankfurt.de:
   * "Mo 12"): Element der SEITE (nicht des Items), dessen Text/Attribut
   * "JJJJ-MM" enthält, z.B. der aktive Monat der Monatsnavigation. */
  pageMonthSelector?: string;
  pageMonthAttribute?: string;
  /** Maximale Seitenzahl bei nextPageSelector-Paginierung (Default 5, max. 12). */
  maxPages?: number;
  /** Liest den Venue-Text aus den Textknoten, die innerhalb des Items direkt
   * auf das gewählte Element folgen (z.B. mdw.ac.at: Ort als unmarkierter
   * Text nach dem Kategorien-<div>). */
  venueAfterSelector?: string;
  /** Kanonischer Spielort, wenn die Liste keinen Venue-Text pro Karte
   * ausgibt und die Quelle keine feste venue_id tragen kann. */
  defaultVenueName?: string;
  /** Regex, das aus dem gelesenen Venue-Text entfernt wird (z.B. Adresse
   * oder vorangestellte Uhrzeit). */
  venueStripPattern?: string;
  /** Exakte Quellbezeichnungen auf kanonische Venue-Namen abbilden. */
  venueNameMap?: Record<string, string>;
  /** Sammel- oder Gastspielorte bewusst überspringen. */
  venueExcludeIfContains?: string[];
  /** CSS-Selektor für ein einzelnes Event-"Karten"-Element. */
  itemSelector: string;
  /** Selektor relativ zum Item für den Titel. Falls "titleAttribute" fehlt,
   * wird standardmäßig nur der ERSTE direkte Text-Kindknoten genutzt (nicht
   * der ganze textContent) — Karten haben oft einen verschachtelten
   * Untertitel-<span>, der sonst mit reingezogen würde. Sites, deren Titel
   * selbst mehrzeilig ist (z.B. per <br> getrennte Komponisten-Liste ohne
   * eigenes Untertitel-Element) setzen titleFullText, um stattdessen den
   * kompletten textContent zu nehmen. */
  titleSelector: string;
  titleAttribute?: string;
  titleFullText?: boolean;
  /** Selektor für den Link zur Event-Detailseite (wird als externalId UND
   * als url verwendet — der Link ist auf solchen Seiten praktisch immer
   * pro Event eindeutig und stabil). Optional: manche Seiten (z.B.
   * residenz-muenchen.de) verlinken nicht jedes Event einzeln, sondern nur
   * auf einen gemeinsamen Ticketanbieter — ohne urlSelector bleiben
   * url/externalId null und die Zuordnung läuft über den Fuzzy-Match
   * (Titel+Venue+Zeit) statt über die exakte (source_id, external_id)-
   * Kurzschluss-Prüfung. */
  urlSelector?: string;
  urlAttribute?: string; // default "href"
  /** Selektor für Datum/Uhrzeit. dateAttribute (z.B. "datetime" bei <time>)
   * wird bevorzugt, sonst wird der Text-Inhalt geparst: unterstützt sowohl
   * "YYYY-MM-DD[ HH:MM]" als auch deutsches Langformat ("27. September
   * 2026" + optional "19 Uhr" irgendwo im selben Text) als auch knappes
   * Format ohne Jahr ("Fr 24 Jul", z.B. st-michael-muenchen.de) — dort wird
   * das Jahr aus dem aktuellen Datum abgeleitet (Kalenderlisten zeigen nur
   * kommende Termine: liegt das Datum im laufenden Jahr bereits > 1 Tag in
   * der Vergangenheit, wird das nächste Jahr angenommen). */
  dateSelector: string;
  dateAttribute?: string;
  /** Separater Selektor für die Uhrzeit, falls sie nicht im selben Element
   * wie das Datum steht (z.B. st-michael-muenchen.de: Datum und Uhrzeit
   * sind zwei getrennte Geschwister-Elemente). Wird an den dateSelector-Text
   * angehängt, bevor geparst wird. */
  timeSelector?: string;
  descriptionSelector?: string;
  imageSelector?: string;
  imageAttribute?: string; // default "src"
  /** Selektor für Tag-/Kategorie-Links relativ zum Item. */
  tagsSelector?: string;
  /** Nur Items behalten, bei denen mindestens ein Tag (kleingeschrieben)
   * eine dieser Zeichenketten enthält — z.B. ["musik", "klassik"]. Leer/
   * fehlend = keine Filterung. */
  includeIfTagContains?: string[];
  /** Regex (als String) gegen den href eines Tag-Links — der Text des
   * ERSTEN Tags, dessen href matcht, wird als venueName verwendet. Für
   * Seiten, die mehrere Säle/Räume unter einer Sammel-URL listen und den
   * Saal nur über das Link-Ziel eines Tags markieren (z.B. gasteig.de). */
  venueTagHrefPattern?: string;
  /** Fallback, falls kein Tag zu venueTagHrefPattern passt (z.B. die
   * gebäudeweite Location statt des einzelnen Saals). */
  venueTagFallbackHrefPattern?: string;
  /** Direkter Selektor für einen Venue-Namen-Text relativ zum Item — für
   * die häufigere Seitenstruktur mit einem eigenen Venue-Element statt
   * Gasteigs Tag-Link-System. Hat Vorrang vor venueTagHrefPattern, falls
   * beide gesetzt sind. */
  venueSelector?: string;
  /** Saal/Buehne als Zusatzangabe der Veranstaltung. */
  venueDetailSelector?: string;
  /** Nur Items behalten, deren (kleingeschriebener) venueName mindestens
   * eine dieser Zeichenketten enthält — z.B. ["isarphilharmonie"], um von
   * einer Seite mit Tourneedaten nur Münchner Konzerte zu behalten. Leer/
   * fehlend = keine Filterung nach Venue. */
  venueAllowlist?: string[];
  /** Basis-URL zum Auflösen relativer href/src-Werte. */
  baseUrl?: string;
  /** CSS-Selektor für einen "nächste Seite"-Link. Manche Quellen (z.B.
   * residenz-muenchen.de) haben keine vorhersagbare Seitennummer-URL-
   * Systematik (Seite 1 nutzt einen anderen Parameter-Wert als Seite 2), der
   * Link muss also pro Seite aus dem jeweiligen HTML gelesen und verfolgt
   * werden statt eine Ziel-URL zu berechnen — siehe extractNextPageUrl()
   * und den Paginierungs-Loop in index.ts. Fehlt dieses Feld, wird nur eine
   * einzelne Seite abgerufen (bisheriges Verhalten, keine Breaking Change
   * für bestehende Quellen). */
  nextPageSelector?: string;
  /** Attribut, das die nächste Seite trägt, falls kein href (z.B. ein reiner
   * JS-Button wie erzbistum-muenchen.de's `<button data-page="2">` ohne
   * eigenen Link). Default "href". Element mit einem "disabled"-Attribut
   * gilt als letzte Seite (kein Fehler, beendet nur die Paginierung). */
  nextPageAttribute?: string;
  /** Falls gesetzt, wird der gelesene Attributwert NICHT als relative URL
   * aufgelöst, sondern als Wert für diesen Query-Parameter auf der
   * AKTUELLEN Seiten-URL gesetzt (z.B. "_page" bei erzbistum-muenchen.de,
   * das serverseitig nur `?_page=N` auswertet statt echte Seiten-Links zu
   * rendern). */
  nextPageParam?: string;
  /** Millisekunden Pause vor jedem Paginierungs-Folgerequest — für Quellen,
   * deren robots.txt einen Crawl-Delay nennt (z.B. erzbistum-muenchen.de:
   * "Crawl-delay: 30"). Ohne dieses Feld kein Delay (bisheriges Verhalten). */
  crawlDelayMs?: number;
  /** Items verwerfen, deren Titel (kleingeschrieben) eine dieser
   * Zeichenketten enthält — z.B. um einen gemischten Musik-Feed auf
   * klassische Konzerte einzugrenzen (nicht-klassische Programmpunkte wie
   * "Marktmusik" haben dort kein eigenes Tag/Kategorie-Feld, nur den
   * Titeltext). Leer/fehlend = keine Filterung. */
  titleExcludeIfContains?: string[];
  /** Items mit einem dieser CSS-Klassen-Fragmente verwerfen. Für Kalender,
   * die Heim- und Gastspielorte mischen, obwohl die Quelle eine feste
   * venue_id besitzt (Gärtnerplatz: ort-102 = Gastspielorte). */
  itemExcludeClassContains?: string[];
  /** Nur Karten mit mindestens einem dieser CSS-Klassenfragmente behalten. */
  itemAllowClassContains?: string[];
}

/** Löst den "nächste Seite"-Link relativ zur AKTUELL abgerufenen Seiten-URL
 * auf (nicht relativ zu config.baseUrl, das für Detail-/Bild-Links relativ
 * zur Seitenwurzel gedacht ist — die nächste-Seite-URL ist typischerweise
 * relativ zur aktuellen Suchergebnis-URL selbst, inklusive derselben
 * Query-Parameter-Basis). Gibt null zurück, wenn kein nextPageSelector
 * konfiguriert ist oder kein passendes Element mit href gefunden wird —
 * beides beendet die Paginierung, kein Fehler. */
export function extractNextPageUrl(
  html: string,
  config: ScrapeConfig,
  currentPageUrl: string,
): string | null {
  if (!config.nextPageSelector) return null;
  try {
    const { document } = parseHTML(html) as any;
    const el = document.querySelector(config.nextPageSelector);
    if (!el || el.hasAttribute?.("disabled")) return null;
    const value = el.getAttribute?.(config.nextPageAttribute ?? "href");
    if (!value) return null;
    if (config.nextPageParam) {
      const url = new URL(currentPageUrl);
      url.searchParams.set(config.nextPageParam, value);
      return url.toString();
    }
    return new URL(value, currentPageUrl).toString();
  } catch {
    return null;
  }
}

export function parseScrape(html: string, config: ScrapeConfig): ParseResult {
  const events: RawEvent[] = [];
  const errors: string[] = [];

  if (!config || typeof config !== "object" || !config.itemSelector) {
    errors.push(
      "scrape source is missing a valid config (itemSelector is required) — see ScrapeConfig in parsers/scrape.ts",
    );
    return { events, errors };
  }

  let document: any;
  try {
    ({ document } = parseHTML(html) as any);
  } catch (err) {
    errors.push(
      `failed to parse HTML: ${err instanceof Error ? err.message : String(err)}`,
    );
    return { events, errors };
  }

  const items = document.querySelectorAll(config.itemSelector);
  if (items.length === 0) {
    errors.push(
      `no elements matched itemSelector "${config.itemSelector}" — the site's markup may have changed`,
    );
    return { events, errors };
  }

  let lastDateRaw: string | null = null;
  const pageMonth = config.pageMonthSelector
    ? extractText(document, config.pageMonthSelector, config.pageMonthAttribute)?.match(/(\d{4})-(\d{1,2})/) ?? null
    : null;
  items.forEach((item: any, i: number) => {
    const label = `item ${i + 1}`;
    try {
      if (config.itemExcludeClassContains?.length) {
        const classes = item.getAttribute?.("class") ?? "";
        if (config.itemExcludeClassContains.some((value) => classes.includes(value))) return;
      }
      if (config.itemAllowClassContains?.length) {
        const classes = item.getAttribute?.("class") ?? "";
        if (!config.itemAllowClassContains.some((value) => classes.includes(value))) return;
      }
      // Weiche Trennstriche (U+00AD, z.B. hfmdk-frankfurt.de/komische-oper-
      // berlin.de "Kla&shy;vier&shy;abend") aus dem Titel entfernen.
      const title = extractText(
        item,
        config.titleSelector,
        config.titleAttribute,
        !config.titleFullText,
      )?.replace(/\u00AD/g, "") || null;
      if (!title) {
        errors.push(`${label}: no title found via "${config.titleSelector}", skipped`);
        return;
      }
      if (config.titleExcludeIfContains?.length) {
        const titleLower = title.toLowerCase();
        if (config.titleExcludeIfContains.some((s) => titleLower.includes(s.toLowerCase()))) {
          return; // not an error — deliberately filtered out, e.g. non-classical items on a mixed feed
        }
      }

      const url = config.urlSelector
        ? resolveUrl(
          extractText(item, config.urlSelector, config.urlAttribute ?? "href"),
          config.baseUrl,
        )
        : null;

      const extractedDateRaw = extractText(item, config.dateSelector, config.dateAttribute);
      if (extractedDateRaw) lastDateRaw = extractedDateRaw;
      let dateRaw = extractedDateRaw ?? (config.dateCarryForward ? lastDateRaw : null);
      if (pageMonth && dateRaw) {
        const day = dateRaw.match(/\d{1,2}/)?.[0];
        dateRaw = day ? `${day}.${pageMonth[2]}.${pageMonth[1]}` : dateRaw;
      }
      const timeRaw = config.timeSelector ? extractText(item, config.timeSelector) : null;
      const combinedDateRaw = timeRaw ? `${dateRaw ?? ""} ${timeRaw}`.trim() : dateRaw;
      const startDateTime = combinedDateRaw ? parseFlexibleDate(combinedDateRaw) : null;
      if (!startDateTime) {
        errors.push(`${label} ("${title}"): no parseable date via "${config.dateSelector}" (got "${combinedDateRaw}"), skipped`);
        return;
      }

      const tagEls = config.tagsSelector ? Array.from(item.querySelectorAll(config.tagsSelector)) : [];
      // deno-lint-ignore no-explicit-any
      const tags = tagEls.map((t: any) => ({
        text: (t.textContent ?? "").trim(),
        href: t.getAttribute?.("href") ?? null,
      }));
      const tagTextsLower = tags.map((t) => t.text.toLowerCase());

      if (config.includeIfTagContains && config.includeIfTagContains.length > 0) {
        const wanted = config.includeIfTagContains.map((s) => s.toLowerCase());
        const matches = tagTextsLower.some((tag) => wanted.some((w) => tag.includes(w)));
        if (!matches) return; // not an error — most items on a general listing page are expected to be filtered out
      }

      // Sites that list multiple rooms/halls under one page (e.g. a venue
      // complex) can mark the room-specific tag via its link target rather
      // than its visible text — venueTagHrefPattern lets a config pick that
      // tag out instead of guessing from tag text alone. Falls back to
      // venueTagFallbackHrefPattern (e.g. the building-level location) if no
      // room-level tag matches. An event can carry SEVERAL room tags at once
      // (a festival spanning multiple halls) — if includeIfTagContains is
      // itself being used as a room filter, prefer whichever room-pattern
      // tag actually matches it over just the first one in DOM order, so a
      // multi-room event gets attributed to the room it was filtered for
      // rather than an arbitrary other room on the same event.
      const roomMatches = config.venueTagHrefPattern
        ? tags.filter((t) => t.href && new RegExp(config.venueTagHrefPattern!).test(t.href))
        : [];
      let venueName: string | null = config.defaultVenueName?.trim() || null;
      if (roomMatches.length > 0) {
        const wanted = (config.includeIfTagContains ?? []).map((s) => s.toLowerCase());
        venueName = roomMatches.find((t) => wanted.includes(t.text.toLowerCase()))?.text
          ?? roomMatches[0].text;
      }
      if (!venueName && config.venueTagFallbackHrefPattern) {
        const re = new RegExp(config.venueTagFallbackHrefPattern);
        venueName = tags.find((t) => t.href && re.test(t.href))?.text ?? null;
      }
      if (config.venueSelector) {
        // Trennzeichen vor dem eigentlichen Namen strippen, z.B.
        // konzerthaus.at: "∙ Schubert-Saal" (Bullet steht im selben Text-
        // Node wie der Saalname, kein eigenes Element dafür) — sonst
        // scheitert der Fuzzy-Match gegen den echten Venue-Namen.
        const rawVenue = extractText(item, config.venueSelector);
        venueName = rawVenue ? rawVenue.replace(/^[∙•|·\-–—\s]+/, "").trim() || rawVenue : venueName;
      }
      if (config.venueAfterSelector) {
        venueName = extractTextAfter(item, config.venueAfterSelector) ?? venueName;
      }
      const venueOriginal = venueName;
      if (venueName && config.venueStripPattern) {
        venueName = venueName.replace(new RegExp(config.venueStripPattern, "gi"), "").trim() || null;
      }
      // Für venueAllowlist: Quellen-Configs nennen dort teils den Originaltext
      // (hr-sinfonieorchester.de "Frankfurt am Main …"), teils den Namen VOR
      // (konzerthaus.de "Großer Saal") oder NACH venueNameMap (mdw.ac.at).
      const venueBeforeMap = venueName;
      if (venueName && config.venueNameMap?.[venueName]) {
        venueName = config.venueNameMap[venueName];
      }
      if (
        venueName && config.venueExcludeIfContains?.some((value) =>
          venueName!.toLocaleLowerCase("de").includes(value.toLocaleLowerCase("de"))
        )
      ) {
        return;
      }
      const venueDetail = config.venueDetailSelector
        ? extractText(item, config.venueDetailSelector)
        : null;

      if (config.venueAllowlist && config.venueAllowlist.length > 0) {
        const wanted = config.venueAllowlist.map((s) => s.toLowerCase());
        const venueOk = [venueName, venueBeforeMap, venueOriginal].some((v) =>
          v != null && wanted.some((w) => v.toLowerCase().includes(w))
        );
        if (!venueOk) return; // not an error — a listing spanning many venues is expected to filter most items out
      }

      const description = config.descriptionSelector
        ? extractText(item, config.descriptionSelector)
        : null;
      const imageUrl = config.imageSelector
        ? resolveUrl(
          extractText(item, config.imageSelector, config.imageAttribute ?? "src"),
          config.baseUrl,
        )
        : null;

      const baseExternalId = config.externalIdSelector
        ? resolveUrl(extractText(item, config.externalIdSelector, config.externalIdAttribute ?? "href"), config.baseUrl)
        : url;
      events.push({
        // Detail-URL ist die natürliche stabile ID, außer die Quelle bündelt
        // mehrere Termine unter einer URL (dann externalIdSelector).
        externalId: baseExternalId && config.externalIdWithDate
          ? `${baseExternalId}#${startDateTime.slice(0, 16)}`
          : baseExternalId,
        title,
        description,
        startDateTime,
        endDateTime: null,
        venueName,
        venueAddress: null,
        venueDetail,
        url,
        imageUrl,
        priceMin: null,
        priceMax: null,
        isFree: tagTextsLower.some((t) => t.includes("gratis") || t.includes("kostenlos")) || null,
      });
    } catch (err) {
      errors.push(
        `${label}: unexpected error — ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  });

  return { events, errors };
}

// Text aller Geschwisterknoten NACH dem Treffer von `selector` innerhalb des
// Items (für Orte, die als unmarkierter Text hinter einem Element stehen).
// deno-lint-ignore no-explicit-any
function extractTextAfter(root: any, selector: string): string | null {
  const marker = root.querySelector(selector);
  if (!marker) return null;
  const parts: string[] = [];
  let node = marker.nextSibling;
  while (node) {
    const value = (node.textContent ?? "").replace(/\s+/g, " ").trim();
    if (value) parts.push(value);
    node = node.nextSibling;
  }
  return parts.join(" ").trim() || null;
}

// deno-lint-ignore no-explicit-any
function extractText(root: any, selector: string, attribute?: string, firstTextNodeOnly = false): string | null {
  // ":scope" = das Item selbst (z.B. wienerphilharmoniker.at: Datum als
  // Attribut direkt auf dem Item-Element).
  const el = selector === ":scope" ? root : root.querySelector(selector);
  if (!el) return null;
  if (attribute) {
    const val = el.getAttribute(attribute);
    return val ? val.trim() : null;
  }
  if (firstTextNodeOnly) {
    // NOT just the first text-node child's own content — linkedom's HTML
    // tokenizer splits a single run of text into SEVERAL sibling text nodes
    // at every named character reference (e.g. "Lobet &amp; Singet" becomes
    // three text nodes: "Lobet ", "&", " Singet"). Stopping at the first one
    // silently truncated any title/text containing an entity (&, umlauts as
    // &auml; etc.) right before it — concatenate ALL direct text-node
    // children instead. Still deliberately excludes nested ELEMENT children
    // (e.g. a subtitle <span>), which is the actual intent of this mode.
    const text = Array.from(el.childNodes)
      // deno-lint-ignore no-explicit-any
      .filter((child: any) => child.nodeType === 3 /* TEXT_NODE */)
      // deno-lint-ignore no-explicit-any
      .map((child: any) => child.textContent ?? "")
      .join("")
      .replace(/\s+/g, " ")
      .trim();
    return text || null;
  }
  const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
  return text || null;
}

function resolveUrl(value: string | null, baseUrl?: string): string | null {
  if (!value) return null;
  if (!baseUrl) return value;
  try {
    return new URL(value, baseUrl).toString();
  } catch {
    return value;
  }
}

// Österreichische Formen (Jänner/Feber) für die Wiener Quellen, z.B.
// mdw.ac.at "09. Jän, 11:00".
const GERMAN_MONTHS: Record<string, number> = {
  "januar": 1,
  "jänner": 1,
  "jaenner": 1,
  "februar": 2,
  "feber": 2,
  "märz": 3,
  "maerz": 3,
  "april": 4,
  "mai": 5,
  "juni": 6,
  "juli": 7,
  "august": 8,
  "september": 9,
  "oktober": 10,
  "november": 11,
  "dezember": 12,
};

const GERMAN_MONTHS_ABBR: Record<string, number> = {
  "jan": 1,
  "jän": 1,
  "feb": 2,
  "mär": 3,
  "mrz": 3,
  "apr": 4,
  "mai": 5,
  "jun": 6,
  "jul": 7,
  "aug": 8,
  "sep": 9,
  "okt": 10,
  "nov": 11,
  "dez": 12,
};

/** Handles "YYYY-MM-DD[ HH:MM]" (gasteig.de's <time datetime> format), as a
 * fallback German long-form date text with an optional "N Uhr" time
 * anywhere in the same string — e.g. "Sonntag, 27. September 2026 19 Uhr"
 * (residenz-muenchen.de, which has no machine-readable date attribute at
 * all) — and, as a final fallback, abbreviated month with no year at all —
 * e.g. "Fr 24 Jul 20:00 Uhr" (st-michael-muenchen.de, which never states
 * the year anywhere, not even on its own detail pages) — where the year is
 * inferred from the current date (see inferYear). Assumes Europe/Berlin
 * local time throughout, same DST logic as parsers/rss.ts's
 * toIsoWithBerlinOffset. */
function parseFlexibleDate(raw: string): string | null {
  const text = raw.trim();

  // Optionales 6. Capture-Group: "Z" oder ein expliziter "+HH:MM"/"-HHMM"-
  // Offset. gasteig.de's <time datetime> ist naive Lokalzeit ohne Suffix
  // (z.B. "2026-07-21 17:00") — dafür ist die Berlin-Offset-Ableitung
  // unten korrekt. muenchen.hoertnagel.de dagegen liefert eine ECHTE UTC-
  // Instanz mit "Z" (z.B. "2026-11-01T15:00:00Z" für 16:00 Ortszeit) — ohne
  // diese Fallunterscheidung würde die Stunde fälschlich nochmal als
  // Lokalzeit interpretiert und der Berlin-Offset ein zweites Mal
  // draufgerechnet (1-2h Versatz).
  const iso = text.match(
    /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{2}):(\d{2})(?::\d{2})?)?(Z|[+-]\d{2}:?\d{2})?/,
  );
  if (iso) {
    const year = parseInt(iso[1], 10);
    const month = parseInt(iso[2], 10);
    const day = parseInt(iso[3], 10);
    const hour = iso[4] !== undefined ? parseInt(iso[4], 10) : 0;
    const minute = iso[5] !== undefined ? parseInt(iso[5], 10) : 0;
    if (iso[6]) {
      const pad2 = (n: number) => n.toString().padStart(2, "0");
      const offset = iso[6] === "Z"
        ? "+00:00"
        : iso[6].length === 5
        ? `${iso[6].slice(0, 3)}:${iso[6].slice(3)}`
        : iso[6];
      return `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:00${offset}`;
    }
    return toBerlinIsoString(year, month, day, hour, minute);
  }

  // Datum als Pfadsegment einer URL (dateAttribute "href"), z.B.
  // ensemble-modern.com "/de/kalender/2026-10-03/9714": verlässlicher als
  // die Kachel ("3 Okt", ohne Jahr). Uhrzeit ggf. aus dem timeSelector.
  const pathDate = text.match(/\/(\d{4})-(\d{2})-(\d{2})(?=\/|#|\?|\s|$)/);
  if (pathDate) {
    const afterPath = text.slice((pathDate.index ?? 0) + pathDate[0].length);
    const timeMatch = afterPath.match(/\s(\d{1,2})[.:](\d{2})\s*Uhr/i) ?? afterPath.match(/\s(\d{1,2}):(\d{2})\b/);
    return toBerlinIsoString(
      parseInt(pathDate[1], 10),
      parseInt(pathDate[2], 10),
      parseInt(pathDate[3], 10),
      timeMatch ? parseInt(timeMatch[1], 10) : 0,
      timeMatch ? parseInt(timeMatch[2], 10) : 0,
    );
  }

  // Punkt nach der Tageszahl optional (nicht zwingend "\."): alteoper.de
  // schreibt "14 September 2026" ohne Punkt, während die meisten anderen
  // bisherigen Quellen "14. September 2026" mit Punkt liefern — beide
  // Formen sind hier bewusst gleichwertig zugelassen.
  const german = text.match(
    /(\d{1,2})\.?\s*(Januar|Februar|März|Maerz|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)\s*(\d{4})/i,
  );
  if (german) {
    const day = parseInt(german[1], 10);
    const month = GERMAN_MONTHS[german[2].toLowerCase()];
    const year = parseInt(german[3], 10);
    if (!month) return null;
    // "19 Uhr" ODER ein nacktes "HH:MM" ohne "Uhr"-Suffix (alteoper.de:
    // "... 2026 20:00 Großer Saal", kein "Uhr"-Wort im Text).
    const timeMatch = text.match(/(\d{1,2})(?:[:.](\d{2}))?\s*Uhr/i) ??
      text.match(/\b(\d{1,2}):(\d{2})\b/);
    const hour = timeMatch ? parseInt(timeMatch[1], 10) : 0;
    const minute = timeMatch && timeMatch[2] !== undefined ? parseInt(timeMatch[2], 10) : 0;
    return toBerlinIsoString(year, month, day, hour, minute);
  }

  // Deutscher Monatsname (ausgeschrieben ODER abgekürzt) OHNE Jahr, mit
  // Punkt direkt hinterm Tag (z.B. "09. Mai" UND "06. Jun" — beide Formen
  // kommen auf derselben toelzerknabenchor.de-Kalenderliste vor: nahe
  // Termine schreiben den Monat aus, weiter entfernte kürzen ihn ab). Anders
  // als der abbreviated-Fallback unten (für Seiten wie st-michael-
  // muenchen.de, "Fr 24 Jul" — Ziffer+Whitespace+Buchstaben OHNE Punkt
  // dazwischen) steht hier zwingend ein "." zwischen Tag und Monat, daher
  // eigener Block statt Wiederverwendung. Uhrzeit kommt per timeSelector als
  // eigenes "HH:MM"-Element dazu, wie beim TT.MM.-Kurzformat unten, nicht
  // als "N Uhr"-Text wie beim german-Block oben. Muss NACH dem german-Block
  // stehen, sonst würde er Daten MIT Jahr vorzeitig ohne Jahr interpretieren.
  const germanNoYear = text.match(
    /(\d{1,2})\.\s*([A-Za-zÄÖÜäöü]{3,})\b/i,
  );
  if (germanNoYear) {
    const day = parseInt(germanNoYear[1], 10);
    const nameLower = germanNoYear[2].toLowerCase();
    const month = GERMAN_MONTHS[nameLower] ?? GERMAN_MONTHS_ABBR[nameLower.slice(0, 3)];
    if (month) {
      // "HH:MM" ohne "Uhr" direkt hinter dem Datum zusätzlich zulassen
      // (mdw.ac.at: "09. Jän, 11:00 <Titel>").
      const afterDate = text.slice((germanNoYear.index ?? 0) + germanNoYear[0].length);
      const timeMatch = text.match(/(\d{1,2})[.:](\d{2})(?=\s*(?:Uhr|[–-]))/) ??
        afterDate.match(/^\W{0,3}(\d{1,2}):(\d{2})\b/);
      const hour = timeMatch ? parseInt(timeMatch[1], 10) : 0;
      const minute = timeMatch ? parseInt(timeMatch[2], 10) : 0;
      const year = inferYear(month, day, hour, minute, text);
      return toBerlinIsoString(year, month, day, hour, minute);
    }
  }

  // Rein numerisches deutsches Kurzformat "TT.MM." ohne Jahr (z.B.
  // muenchener-biennale.de: Kalenderliste zeigt nur "23.04.", Jahr steht nur
  // im Seitentitel/Zeitraum, nicht pro Termin). Uhrzeit kommt hier über
  // timeSelector als eigenes Element dazu (z.B. "18:00") und wird an den
  // Datumstext angehängt, bevor geparst wird — Doppelpunkt statt "Uhr"
  // unterscheidet die Uhrzeit zuverlässig von den Punkten im Datum selbst.
  // \d{4} MUSS vor \d{2} in der Alternation stehen: Regex-Alternation
  // versucht Alternativen von links nach rechts und nimmt den ERSTEN
  // Treffer, prüft nicht, ob die längere Alternative auch passen würde —
  // bei "\d{2}|\d{4}" zuerst würde ein 4-stelliges Jahr wie "2026" nur als
  // "20" (+2020 statt 2026) gelesen (hfm-berlin.de: "10.09.2026").
  const numericGerman = text.match(/(\d{1,2})\.(\d{1,2})\.(?:(\d{4}|\d{2}))?/);
  if (numericGerman) {
    const day = parseInt(numericGerman[1], 10);
    const month = parseInt(numericGerman[2], 10);
    if (month >= 1 && month <= 12) {
      // Fallback auf ein nacktes "HH:MM" ohne "Uhr"/Gedankenstrich danach:
      // die-hamburgische-staatsoper.de liefert Datum ("Fr 28.8.26") und
      // Uhrzeit ("19:30") als zwei separate Elemente ohne jedes Suffix am
      // Zeile-Ende — das Doppelpunkt-Format allein reicht hier schon zur
      // eindeutigen Unterscheidung vom Punkt-getrennten Datum selbst.
      // "H" als weiteres Uhrzeit-Suffix neben "Uhr": hfm-berlin.de schreibt
      // "19.30 H" statt "19.30 Uhr".
      // Volle Stunden ohne Minuten: hfm-berlin.de "09.12.2026 19 H".
      const timeMatch = text.match(/(\d{1,2})[.:](\d{2})(?=\s*(?:Uhr|H\b|[–-]))/) ??
        text.match(/\b(\d{1,2}):(\d{2})\b/) ??
        text.match(/\s(\d{1,2})()\s*(?:Uhr|H)\b/);
      const hour = timeMatch ? parseInt(timeMatch[1], 10) : 0;
      const minute = timeMatch?.[2] ? parseInt(timeMatch[2], 10) : 0;
      const parsedYear = numericGerman[3] ? parseInt(numericGerman[3], 10) : null;
      const year = parsedYear != null
        ? (parsedYear < 100 ? 2000 + parsedYear : parsedYear)
        : inferYear(month, day, hour, minute, text);
      return toBerlinIsoString(year, month, day, hour, minute);
    }
  }

  // Slash-getrenntes numerisches Format "TT/MM/JJ" (konzerthaus.at:
  // ".text-date" liefert "28/08/26", Uhrzeit separat als "Fr, 19.30 Uhr" —
  // Punkt statt Doppelpunkt als Dezimaltrenner, deckt das bereits vorhandene
  // "Uhr"-Regex unten ab ([:.] statt nur [:])). Muss NACH dem
  // Punkt-getrennten numericGerman-Block stehen (kein Überschneidungsrisiko,
  // da hier zwingend Slashes statt Punkte nötig sind), sonst rein additiv.
  const numericSlash = text.match(/(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})/);
  if (numericSlash) {
    const day = parseInt(numericSlash[1], 10);
    const month = parseInt(numericSlash[2], 10);
    if (month >= 1 && month <= 12) {
      const timeMatch = text.match(/(\d{1,2})(?:[:.](\d{2}))?\s*Uhr/i);
      const hour = timeMatch ? parseInt(timeMatch[1], 10) : 0;
      const minute = timeMatch && timeMatch[2] !== undefined ? parseInt(timeMatch[2], 10) : 0;
      const parsedYear = parseInt(numericSlash[3], 10);
      const year = numericSlash[3].length === 2 ? 2000 + parsedYear : parsedYear;
      return toBerlinIsoString(year, month, day, hour, minute);
    }
  }

  // No period-after-day and no 4-digit year, e.g. "Fr 24 Jul" — the leading
  // weekday abbreviation has no digit before it, so matching "digit(s) +
  // whitespace + letters" directly lands on "24 Jul" without needing to
  // explicitly strip "Fr" first.
  // \s* statt \s+: hr-sinfonieorchester.de liefert "Do.1Okt 19:00 Uhr"
  // (Tag und Monat in getrennten Spans ohne Leerraum dazwischen).
  const abbreviated = text.match(/(\d{1,2})\s*([A-Za-zÄÖÜäöü]{3,4})\b/);
  if (abbreviated) {
    const day = parseInt(abbreviated[1], 10);
    const month = GERMAN_MONTHS_ABBR[abbreviated[2].toLowerCase().slice(0, 3)];
    if (month) {
      // Fallback: "HH:MM" ohne "Uhr" hinter dem Datum (boulezsaal.de:
      // "16 MÄRZ" + timeSelector "Di., 19:30").
      const afterDate = text.slice((abbreviated.index ?? 0) + abbreviated[0].length);
      const timeMatch = text.match(/(\d{1,2})(?:[:.](\d{2}))?\s*Uhr/i) ??
        afterDate.match(/\b(\d{1,2}):(\d{2})\b/);
      const hour = timeMatch ? parseInt(timeMatch[1], 10) : 0;
      const minute = timeMatch && timeMatch[2] !== undefined ? parseInt(timeMatch[2], 10) : 0;
      const year = inferYear(month, day, hour, minute, text);
      return toBerlinIsoString(year, month, day, hour, minute);
    }
  }

  return null;
}

/** Calendar listings only ever show upcoming events, so a year-less date is
 * either this year or next. If reading it in the current year would already
 * be more than a day in the past, it must mean next year instead (e.g. "15
 * Jan" encountered while scraping in December). The 1-day buffer absorbs
 * the Berlin-vs-UTC offset without needing exact timezone math here. */
const WEEKDAY_PREFIX =
  /^\W*(Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag|Mo|Di|Mi|Do|Fr|Sa|So)\b/i;
const WEEKDAY_INDEX: Record<string, number> = { so: 0, mo: 1, di: 2, mi: 3, do: 4, fr: 5, sa: 6 };

function inferYear(month: number, day: number, hour: number, minute: number, text = ""): number {
  const now = new Date();
  const currentYear = now.getUTCFullYear();
  const candidateMs = Date.UTC(currentYear, month - 1, day, hour, minute);
  const oneDayMs = 24 * 60 * 60 * 1000;
  const inferred = candidateMs < now.getTime() - oneDayMs ? currentYear + 1 : currentYear;

  // Steht ein Wochentag vor dem Datum, entscheidet er das Jahr: Listen wie
  // hfmt-hamburg.de führen auch bereits vergangene Termine ("Do., 20.08.")
  // ohne Jahreszahl — ohne diese Prüfung würden sie fälschlich ins
  // nächste Jahr verschoben und als Phantom-Zukunftstermine importiert.
  const weekdayMatch = text.match(WEEKDAY_PREFIX);
  if (weekdayMatch) {
    const wanted = WEEKDAY_INDEX[weekdayMatch[1].slice(0, 2).toLowerCase()];
    const weekdayOf = (y: number) => new Date(Date.UTC(y, month - 1, day)).getUTCDay();
    if (weekdayOf(inferred) !== wanted && weekdayOf(inferred - 1) === wanted) return inferred - 1;
  }
  return inferred;
}

function toBerlinIsoString(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): string | null {
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return null;
  }
  const isSummer = isBerlinSummerTime(year, month, day, hour);
  const offset = isSummer ? "+02:00" : "+01:00";
  const pad = (n: number) => n.toString().padStart(2, "0");
  return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:00${offset}`;
}

function isBerlinSummerTime(year: number, month: number, day: number, hour: number): boolean {
  const naiveMs = Date.UTC(year, month - 1, day, hour);
  const dstStart = lastSundayUtcMs(year, 2, 1);
  const dstEnd = lastSundayUtcMs(year, 9, 1);
  return naiveMs >= dstStart && naiveMs < dstEnd;
}

function lastSundayUtcMs(year: number, monthIndex0: number, hour: number): number {
  const lastDayOfMonth = new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
  const lastDate = new Date(Date.UTC(year, monthIndex0, lastDayOfMonth));
  const dow = lastDate.getUTCDay();
  const lastSundayDate = lastDayOfMonth - dow;
  return Date.UTC(year, monthIndex0, lastSundayDate, hour);
}
