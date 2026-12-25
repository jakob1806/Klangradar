// Lokale Vorplanung der Klangradar KI (ohne Netz und Datenbank), aus index.ts
// ausgelagert, damit coach.test.ts sie prüfen kann.
export type Json = Record<string, unknown>;
export type Filters = { date_from?: string; date_to?: string; max_budget?: number; city?: string; query?: string; exclude_opera?: boolean };

export function dateRange(date: Date) {
  const from = new Date(date); from.setHours(0, 0, 0, 0);
  const to = new Date(from); to.setDate(to.getDate() + 1);
  return { date_from: from.toISOString(), date_to: to.toISOString() };
}

// Nutzerfeedback: "diesen Monat"/"nächsten Monat" wurde bislang gar nicht
// erkannt -- ohne date_from/date_to griff der 90-Tage-Standardzeitraum der
// RPC, was zwar nicht zu leeren Ergebnissen führt, aber Monatsanfragen nicht
// wie erwartet eingrenzt.
export function monthRange(monthsFromNow: number) {
  const from = new Date();
  from.setDate(1); from.setHours(0, 0, 0, 0);
  from.setMonth(from.getMonth() + monthsFromNow);
  const to = new Date(from);
  to.setMonth(to.getMonth() + 1);
  return { date_from: from.toISOString(), date_to: to.toISOString() };
}

export const KNOWN_CITIES = ["München", "Berlin", "Hamburg", "Frankfurt", "Wien"];

// Einzige Quelle für "welche Stadt steht ausdrücklich im Text" -- wird sowohl
// vom lokalen Fallback-Planer als auch danach erneut auf das Ergebnis des
// KI-Planers angewendet (siehe unten), damit ein von der KI selbst
// geratener Stadtname den korrekten Default niemals stillschweigend
// überschreiben kann.
export function explicitCityIn(message: string): string | undefined {
  const q = message.toLocaleLowerCase("de-DE");
  return KNOWN_CITIES.find((c) => q.includes(c.toLocaleLowerCase("de-DE")));
}

export function localPlan(message: string, defaultCity?: string): { intent: string; shouldSearchEvents: boolean; filters: Filters; memoryProposal?: Json; goalProposal?: Json } {
  const q = message.toLocaleLowerCase("de-DE");
  const filters: Filters = {};
  const budget = q.match(/(?:unter|max(?:imal)?|bis|budget(?: von)?)\s*(\d{1,4})(?:\s*€|\s*euro)?/);
  if (budget) filters.max_budget = Number(budget[1]);
  if (/kostenlos|gratis|eintritt frei/.test(q)) filters.max_budget = 0;
  if (/ohne oper|keine oper/.test(q)) filters.exclude_opera = true;
  // Nutzerfeedback: "Datenanbindung ... nur auf ausgewählter Stadt
  // basierend" -- ohne explizit im Text genannte Stadt fällt der Filter
  // jetzt auf die im Client gerade gewählte Stadt zurück (siehe
  // "city_id"/"city_name" im Request-Body), statt implizit alle Städte
  // zu durchsuchen.
  filters.city = explicitCityIn(message) ?? defaultCity;
  const music = ["barock", "oper", "sinfonie", "symphonie", "kammermusik", "chor", "klavier", "mozart", "bach", "mahler", "beethoven"];
  // Nutzerfeedback: "keinen Anschluss ... wenn man sie ueber echte Konzerte
  // oder Daten fragen will" -- schlaegt der externe Planungsaufruf fehl oder
  // liefert keinen query-Filter, kannte der lokale Fallback bislang nur eine
  // feste Genre-Wortliste. Venue-/Kuenstlernamen (z.B. "Isarphilharmonie")
  // gehen als Grossschreibungs-Eigennamen in den Originaltext daher als
  // Fallback-Suchbegriff ein.
  // Nutzerfeedback: "Konzerte diesen Monat in der Isarphilharmonie" fand
  // nichts, obwohl echte Events existieren -- Ursache war, dass diese
  // Heuristik den ERSTEN grossgeschriebenen Wort-Treffer nimmt. Im Deutschen
  // sind aber ALLE Substantive grossgeschrieben, also traf sie hier
  // "Konzerte" statt "Isarphilharmonie" und die SQL-Suche lief komplett ins
  // Leere. Fix: eine breitere Liste generischer, in Konzert-Anfragen
  // typischer Substantive ausschliessen UND den LETZTEN Treffer statt den
  // ersten nehmen -- Venue-/Künstlernamen stehen in natürlicher deutscher
  // Formulierung fast immer am Ende, nach Präpositionen wie "in der/im/von".
  // Nutzerfeedback (zweiter Anlauf): "Empfiehl mir ein Konzert unter 30
  // Euro" fing danach faelschlich "Euro" als Suchbegriff (letzter groko-
  // geschriebener Treffer nach dem Ausschluss von "Konzert") und schraenkte
  // die Suche unnoetig ein. Zwei zusaetzliche Sicherungen: ein negativer
  // Lookbehind schliesst Woerter direkt nach einer Zahl aus (Waehrungs-/
  // Einheitenangaben wie "30 Euro", "2 Stunden"), und die Stopwortliste
  // deckt jetzt auch gaengige Imperativ-Verben und Einheiten ab.
  const stopwords = new Set([
    "Ich", "Wie", "Was", "Wann", "Wo", "Gibt", "Kannst", "Bitte", "Zeig", "Zeige", "Suche", "Finde", "Klangradar",
    "Empfiehl", "Erklaere", "Erkläre", "Sag", "Zeigt", "Hilf", "Waehl", "Wähl", "Plane", "Buche",
    "Konzert", "Konzerte", "Veranstaltung", "Veranstaltungen", "Termin", "Termine", "Ticket", "Tickets", "Karte", "Karten",
    "Monat", "Monate", "Woche", "Wochen", "Wochenende", "Tag", "Tage", "Abend", "Abende", "Musik", "Programm",
    "Euro", "Stunden", "Stunde", "Minuten", "Minute", "Prozent", "Grad", "Uhr",
  ]);
  const properNoun = message
    .match(/(?<!\d\s)[A-ZÄÖÜ][\wÀ-ÿ'-]{2,}(?:\s[A-ZÄÖÜ][\wÀ-ÿ'-]{2,})?/g)
    ?.filter((w) => !stopwords.has(w.split(" ")[0]))
    .pop();
  filters.query = music.find((word) => q.includes(word)) ?? properNoun;
  const target = new Date();
  if (/übermorgen/.test(q)) target.setDate(target.getDate() + 2);
  else if (/morgen/.test(q)) target.setDate(target.getDate() + 1);
  else if (/samstag/.test(q)) target.setDate(target.getDate() + ((6 - target.getDay() + 7) % 7 || 7));
  else if (/sonntag/.test(q)) target.setDate(target.getDate() + ((7 - target.getDay()) % 7 || 7));
  if (/heute|morgen|übermorgen|samstag|sonntag/.test(q)) Object.assign(filters, dateRange(target));
  else if (/nächsten monat/.test(q)) Object.assign(filters, monthRange(1));
  else if (/diesen monat/.test(q)) Object.assign(filters, monthRange(0));
  const search = /find|such|empfiehl|konzert|abend|wochenende|heute|morgen|samstag|sonntag|monat/.test(q);
  const intent = /warum|profil|geschmack/.test(q) ? "explain_profile" : /trend|häufig|meistens|langfristig/.test(q) ? "behavior_trend" : /plan|abend/.test(q) ? "plan_evening" : search ? "find_events" : "general";
  return { intent, shouldSearchEvents: search, filters: Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== undefined)) };
}

/** Klare Suchanfrage: lokale Vorplanung genügt, KI-Planer unnötig. */
// 14.11.2026 (Nutzerfeedback „beantwortet Fragen nicht oder falsch“):
// Wissens- und Servicefragen („Was kostet die Garderobe …“, „Wie lange
// dauert …“, „Wer war …“) sind keine Konzertsuche – vorher landeten sie in
// der Suche und bekamen eine Trefferliste statt einer Antwort.
export function isKnowledgeQuestion(message: string): boolean {
  const q = message.toLocaleLowerCase("de-DE");
  if (/\b(finde|such|empfiehl|empfehl|zeig mir|welche konzerte|was läuft|was passt|konzerte (am|heute|morgen|diese|nächste))/.test(q)) return false;
  return /\?|^(was|wie|wer|wann|wo|warum|wieso|weshalb|welche[rs]?|gibt es|kann man|darf man|muss man|ist|sind|hat|erklär|erzähl)\b|kostet|preis der|garderobe|parken|parkplatz|anreise|einlass|dresscode|kleidung|dauer|pause|barrierefrei|rollstuhl|essen|trinken|sitzplan|akustik|geschichte|bedeutung/.test(q);
}

export function isClearSearch(message: string, plan: ReturnType<typeof localPlan>): boolean {
  const q = message.toLocaleLowerCase("de-DE");
  if (/merk dir|merke dir|vergiss|mein ziel|ziel:|ich möchte (mehr|öfter|jeden)/.test(q)) return false;
  if (!plan.shouldSearchEvents) return false;
  return Boolean(plan.filters.date_from || plan.filters.query || plan.filters.max_budget !== undefined);
}

export function safeObject(raw: unknown): Json | undefined {
  if (typeof raw !== "string" || !raw.trim()) return undefined;
  try { const parsed = JSON.parse(raw); return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : undefined; } catch { return undefined; }
}
