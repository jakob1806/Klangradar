// Umgebaut von Claude Code am 01.11.2026 (Mitteilungs-Konzept, Klasse
// "Wichtig"): nur noch Absage, Verschiebung und stabile Zeitänderungen
// (≥ 30 Min., seit ≥ 60 Min. unverändert) – sofort, für gemerkte, geplante
// und Abo-Konzerte. Zeitänderungen lassen sich abschalten (push_changes),
// Absagen nicht. Preisänderungen sind kein Push mehr, "fast ausverkauft"
// kommt gebündelt über push-dispatcher.
// Zweite Push-Benachrichtigungsart (Task #15, Fortsetzung von
// notify-reminders/index.ts): Preisänderung, fast ausverkauft, Absage/
// Verschiebung — für Nutzer mit einem Favoriten-Eintrag auf dem betroffenen
// Event. Speist sich aus event_changes (Trigger log_event_changes,
// Migrationen 20261002000011/…14), das unabhängig vom Schreibpfad jede
// relevante Änderung protokolliert.
//
// "new_matching_events" und "followed_ensemble_new_event" (die anderen
// beiden notification_preferences-Spalten) sind bewusst NICHT Teil dieser
// Funktion — beide brauchen ein Matching NEUER Events gegen Nutzerprofile/
// Favoriten statt eine Änderung an einem bereits favorisierten Event,
// architektonisch ein anderer Baustein. Siehe Erweiterungsplan.
//
// Aufruf: POST {} — läuft per Cron, verarbeitet event_changes der letzten 3
// Tage (begrenzt, damit ein Ausfall des Crons nicht Monate alter Änderungen
// auf einmal nachfeuert), maximal 200 pro Lauf. notification_log verhindert
// Doppelversand pro (Nutzer, Event, Anlass).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { sendPushToTokens } from "../_shared/fcm.ts";
import { sendLiveActivityUpdate, swiftDate } from "../_shared/apns.ts";

interface EventChangeRow {
  id: number;
  event_id: string;
  field_name: string;
  old_value: string | null;
  new_value: string | null;
  changed_at: string;
}

const STATUS_LABEL: Record<string, string> = {
  cancelled: "abgesagt",
  postponed: "verschoben",
};

/** Anlass + Push-Text für eine event_changes-Zeile, oder null wenn diese
 * Zeile (noch) keinen eigenen Push wert ist (z.B. eine Statusänderung ohne
 * Absage/Verschiebung — der Trigger loggt jede Statusänderung, nicht jede
 * ist push-würdig). */
function notificationFor(
  change: EventChangeRow,
  eventTitle: string,
  currentStart?: string | null,
): { type: string; prefsColumn: "push_changes" | null; title: string; body: string } | null {
  switch (change.field_name) {
    case "start_datetime": {
      // Quellen schwanken teils hin und her (26.750 Zeitänderungen in 30
      // Tagen) – nur deutliche, inzwischen stabile Änderungen melden.
      if (!change.old_value || !change.new_value || !currentStart) return null;
      const oldMs = Date.parse(change.old_value), newMs = Date.parse(change.new_value);
      if (!Number.isFinite(oldMs) || !Number.isFinite(newMs) || Math.abs(newMs - oldMs) < 30 * 60000) return null;
      if (Date.parse(currentStart) !== newMs || Date.now() - Date.parse(change.changed_at) < 60 * 60000) return null;
      const when = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }).format(new Date(newMs));
      return { type: "time_changed", prefsColumn: "push_changes", title: eventTitle, body: `Neuer Termin: ${when} Uhr.` };
    }
    case "status": {
      const label = change.new_value ? STATUS_LABEL[change.new_value] : undefined;
      if (!label) return null; // andere Statuswechsel (z.B. interne Korrekturen) sind kein Push wert
      return {
        type: "status_changed",
        // Kritische Information (Absage/Verschiebung) — keine eigene
        // notification_preferences-Spalte, wird nicht durch ein Opt-out
        // unterdrückt (siehe docs/06-mvp-plan.md: "kritische Änderungen").
        prefsColumn: null,
        title: eventTitle,
        body: `Die Veranstaltung wurde ${label}.`,
      };
    }
    case "cast": {
      // Erstellt von Claude Code (26.10.2026): Besetzungsänderung aus
      // detect_cast_changes() — new_value "+ Name, …", old_value "− Name, …".
      const added = change.new_value?.trim();
      const removed = change.old_value?.trim();
      const body = added && removed
        ? `Besetzungsänderung: ${added} statt ${removed}.`
        : added ? `Neu dabei: ${added}.` : `Nicht mehr dabei: ${removed}.`;
      return { type: "cast_changed", prefsColumn: null, title: eventTitle, body };
    }
    case "tickets": {
      // Erstellt von Claude Code (18.11.2026): detect_ticket_changes() –
      // ausverkauftes, gemerktes Konzert hat wieder Karten.
      return {
        type: "tickets_available",
        prefsColumn: null,
        title: eventTitle,
        body: change.new_value === "few_left" ? "Es gibt wieder Karten – aber nur noch wenige." : "Es gibt wieder Karten.",
      };
    }
    case "price_min": {
      const oldPrice = Number(change.old_value), newPrice = Number(change.new_value);
      if (!Number.isFinite(oldPrice) || !Number.isFinite(newPrice)) return null;
      const fmt = (v: number) => v.toLocaleString("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
      return { type: "price_drop", prefsColumn: null, title: eventTitle, body: `Karten jetzt ab ${fmt(newPrice)} (vorher ab ${fmt(oldPrice)}).` };
    }
    default:
      return null;
  }
}

import { requireInternalAuth } from "../_shared/internalAuth.ts";

/** Gleiche Regeln wie ConcertTimes.compute in der iOS-App. */
function doorsMinutes(text: string | null | undefined): number | null {
  if (!text) return null;
  const lower = text.toLowerCase();
  if (!/einlass|öffn|vor beginn|vorher/.test(lower)) return null;
  if (/eine stunde|1 stunde/.test(lower)) return 60;
  if (/halbe stunde/.test(lower)) return 30;
  const m = lower.match(/(\d{2,3})\s*(minuten|min\.?)/);
  const v = m ? Number(m[1]) : NaN;
  return v >= 10 && v <= 120 ? v : null;
}

// deno-lint-ignore no-explicit-any
async function updateLiveActivities(supabase: any, eventId: string, notice: string) {
  const { data: tokens } = await supabase.from("live_activity_tokens").select("token").eq("event_id", eventId);
  const list = (tokens ?? []).map((r: { token: string }) => r.token);
  if (list.length === 0) return;
  const { data: ev } = await supabase
    .from("events")
    .select("start_datetime, end_datetime, duration_minutes, has_intermission, status, venues(doors_info_de)")
    .eq("id", eventId)
    .maybeSingle();
  if (!ev) return;
  const start = Date.parse(ev.start_datetime);
  let end: number | null = ev.end_datetime ? Date.parse(ev.end_datetime) : null;
  let endEstimated = end == null;
  if (end == null && ev.duration_minutes) { end = start + ev.duration_minutes * 60000; endEstimated = false; }
  const state: Record<string, unknown> = { phase: ev.status === "cancelled" ? "cancelled" : "upcoming", notice, startAt: swiftDate(start) };
  const doors = doorsMinutes(ev.venues?.doors_info_de);
  state.doorsAt = swiftDate(start - (doors ?? 45) * 60000);
  state.doorsEstimated = doors == null;
  if (ev.has_intermission) {
    const length = end != null ? end - start : 120 * 60000;
    const pause = start + length / 2 - 10 * 60000;
    state.pauseAt = swiftDate(pause);
    state.pauseEndAt = swiftDate(pause + 20 * 60000);
  }
  if (end != null) { state.endAt = swiftDate(end); state.endEstimated = endEstimated; }
  const results = await sendLiveActivityUpdate(list, state);
  const invalid = results.filter((r) => r.invalidToken).map((r) => r.token);
  if (invalid.length) await supabase.from("live_activity_tokens").delete().in("token", invalid);
}

Deno.serve(async (req) => {
  const unauthorized = await requireInternalAuth(req);
  if (unauthorized) return unauthorized;

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Nur POST" }), { status: 405 });
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  );

  const since = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
  // Absagen getrennt laden, damit die vielen Zeitänderungen sie nicht verdrängen.
  const fetchChanges = (fields: string[], limit: number) => supabase
    .from("event_changes")
    .select("id, event_id, field_name, old_value, new_value, changed_at")
    .in("field_name", fields)
    .gte("changed_at", since)
    .order("changed_at", { ascending: false })
    .limit(limit)
    .returns<EventChangeRow[]>();
  // 18.11.2026: Besetzung, Restkarten und Preis wurden bisher nie geladen
  // (nur status/start_datetime) – deren Pushes kamen daher nie an.
  const [statusResult, timeResult, otherResult] = await Promise.all([
    fetchChanges(["status"], 200),
    fetchChanges(["start_datetime"], 300),
    fetchChanges(["cast", "tickets", "price_min"], 200),
  ]);
  const fetchError = statusResult.error ?? timeResult.error ?? otherResult.error;
  const changes = [...(statusResult.data ?? []), ...(timeResult.data ?? []), ...(otherResult.data ?? [])];

  if (fetchError) {
    return new Response(JSON.stringify({ error: fetchError.message }), { status: 500 });
  }
  if (!changes || changes.length === 0) {
    return new Response(JSON.stringify({ processed: 0, message: "Keine relevanten Änderungen." }));
  }

  let notified = 0;
  let skippedPreference = 0;
  let skippedNoToken = 0;
  let invalidTokensRemoved = 0;
  const errors: string[] = [];

  // Sammelabfragen statt 5-6 REST-Anfragen je Änderung (Claude Code,
  // 11.12.2026): jede REST-Anfrage ist ein Logeintrag; dieser Job erzeugte
  // so ~190.000 Anfragen pro Tag und sprengte das Log-Kontingent.
  const nowIso = new Date().toISOString();
  const eventIds = [...new Set(changes.map((c) => c.event_id))];
  const chunks = <T,>(list: T[], size = 150) =>
    Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
  // deno-lint-ignore no-explicit-any
  const loadAll = async (build: (ids: string[]) => any, ids: string[]) => {
    const rows: Record<string, unknown>[] = [];
    for (const part of chunks(ids)) {
      const { data, error } = await build(part);
      if (error) throw new Error(error.message);
      rows.push(...(data ?? []));
    }
    return rows;
  };
  const eventsById = new Map<string, { title: string; slug: string; start_datetime: string }>();
  for (const e of await loadAll((ids) => supabase.from("events").select("id, title, slug, start_datetime").in("id", ids).gte("start_datetime", nowIso), eventIds)) {
    eventsById.set(e.id as string, e as { title: string; slug: string; start_datetime: string });
  }
  const futureIds = [...eventsById.keys()];
  const usersByEvent = new Map<string, Set<string>>();
  const addUser = (eventId: string, userId: string) => {
    if (!usersByEvent.has(eventId)) usersByEvent.set(eventId, new Set());
    usersByEvent.get(eventId)!.add(userId);
  };
  const [favRows, plannedRows, aboRows, liveRows] = futureIds.length
    ? await Promise.all([
      loadAll((ids) => supabase.from("favorites").select("event_id, user_id").in("event_id", ids), futureIds),
      loadAll((ids) => supabase.from("event_attendance").select("event_id, user_id").in("event_id", ids).eq("status", "planned"), futureIds),
      loadAll((ids) => supabase.from("event_concert_subscriptions").select("event_id, subscription_id").in("event_id", ids), futureIds),
      loadAll((ids) => supabase.from("live_activity_tokens").select("event_id").in("event_id", ids), futureIds),
    ])
    : [[], [], [], []];
  for (const r of [...favRows, ...plannedRows]) addUser(r.event_id as string, r.user_id as string);
  const aboIdsAll = [...new Set(aboRows.map((r) => r.subscription_id as string))];
  if (aboIdsAll.length) {
    const subUsers = await loadAll((ids) => supabase.from("user_concert_subscriptions").select("subscription_id, user_id").in("subscription_id", ids), aboIdsAll);
    const usersBySub = new Map<string, string[]>();
    for (const r of subUsers) usersBySub.set(r.subscription_id as string, [...(usersBySub.get(r.subscription_id as string) ?? []), r.user_id as string]);
    for (const r of aboRows) for (const u of usersBySub.get(r.subscription_id as string) ?? []) addUser(r.event_id as string, u);
  }
  const eventsWithLiveActivity = new Set(liveRows.map((r) => r.event_id as string));
  // Live-Aktivitäten nur für frische Änderungen (seit dem letzten Takt),
  // sonst würden sie bei jedem Lauf drei Tage lang erneut gesendet.
  // 80 min: Zeitänderungen meldet notificationFor() erst nach 60 min.
  const liveSince = Date.now() - 80 * 60 * 1000;

  for (const change of changes) {
    try {
      const event = eventsById.get(change.event_id);
      if (!event) continue;

      const notification = notificationFor(change, event.title as string, event.start_datetime as string);
      if (!notification) continue;

      if (eventsWithLiveActivity.has(change.event_id) && Date.parse(change.changed_at) >= liveSince) {
        try {
          await updateLiveActivities(supabase, change.event_id, notification.body);
        } catch (err) {
          errors.push(`live-activity ${change.event_id}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      const favoriteRows = [...(usersByEvent.get(change.event_id) ?? [])].map((user_id) => ({ user_id }));
      if (favoriteRows.length === 0) continue;

      for (const fav of favoriteRows) {
        const { data: alreadySent } = await supabase
          .from("notification_log")
          .select("id")
          .eq("user_id", fav.user_id)
          .eq("event_id", change.event_id)
          .eq("notification_type", notification.type)
          .maybeSingle();
        if (alreadySent) continue;

        if (notification.prefsColumn) {
          const { data: prefs } = await supabase
            .from("notification_preferences")
            .select(notification.prefsColumn)
            .eq("user_id", fav.user_id)
            .maybeSingle();
          const prefsRecord = prefs as Record<string, boolean> | null;
          if (prefsRecord?.[notification.prefsColumn] === false) {
            skippedPreference++;
            continue;
          }
        }

        const { data: tokenRows } = await supabase
          .from("push_tokens")
          .select("token")
          .eq("user_id", fav.user_id);
        const tokens = (tokenRows ?? []).map((t) => t.token as string);
        if (tokens.length === 0) {
          skippedNoToken++;
          continue;
        }

        const results = await sendPushToTokens(tokens, {
          title: notification.title,
          body: notification.body,
          data: { route: `/event/${event.slug}` },
          // Aktionen in der Mitteilung (02.11.2026): öffnen, Freunde informieren.
          category: "CHANGE",
        });
        const invalidTokens = results.filter((r) => r.invalidToken).map((r) => r.token);
        if (invalidTokens.length > 0) {
          await supabase.from("push_tokens").delete().in("token", invalidTokens);
          invalidTokensRemoved += invalidTokens.length;
        }

        await supabase.from("notification_log").insert({
          user_id: fav.user_id,
          event_id: change.event_id,
          notification_type: notification.type,
        });
        if (results.some((r) => r.ok)) notified++;
      }
    } catch (err) {
      errors.push(`change ${change.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return new Response(
    JSON.stringify({
      changesProcessed: changes.length,
      notified,
      skippedPreference,
      skippedNoToken,
      invalidTokensRemoved,
      errorCount: errors.length,
      errors: errors.slice(0, 10),
    }),
  );
});
