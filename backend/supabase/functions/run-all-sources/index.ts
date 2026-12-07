// Orchestriert einen Ingestion-Lauf über ALLE aktiven Quellen mit echter,
// begrenzter Nebenläufigkeit — löst run_all_active_sources() (SQL-Funktion,
// siehe 20260815000001_daily_ingestion_cron.sql) ab, die pro Quelle einen
// unbegrenzten, nicht aggregierten pg_net.http_post-Fire-and-forget-Request
// abgesetzt hat (keine Backpressure, kein gesammeltes Ergebnis).
//
// Ruft ingest-source's Kernlogik (runIngestion()) DIREKT auf, nicht per HTTP
// gegen sich selbst — vermeidet einen unnötigen Netzwerk-Umweg auf derselben
// Edge-Runtime. Der tägliche pg_cron-Job ruft künftig nur noch DIESE eine
// Funktion auf statt pro Quelle einzeln zu loopen.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
// core.ts, NOT index.ts — index.ts has its own top-level Deno.serve() call,
// and importing it here would silently register it as this isolate's
// request handler too (see core.ts's file comment for the bug that caused).
import { SUPPORTED_TYPES } from "../ingest-source/core.ts";
import { requireInternalAuth } from "../_shared/internalAuth.ts";
import { effectiveFrequencyMinutes, type SourceSchedule } from "./schedule.ts";

// Bewusst niedrig gehalten: viele Quellen könnten dieselbe Ziel-Domain
// treffen (z.B. mehrere Gasteig-Säle unter derselben Basis-URL), eine hohe
// Parallelität würde robots.txt-Crawl-Delay-Erwartungen einzelner Quellen
// unterlaufen, auch wenn jede Quelle für sich genommen ihren eigenen Delay
// einhält (siehe crawlDelayMs in ingest-source/index.ts) — das gilt nur
// zwischen Paginierungs-Schritten DERSELBEN Quelle, nicht quellenübergreifend.
// Seit 31.10.2026: Quellen laufen nicht mehr in dieser Instanz, sondern je
// in einem eigenen ingest-source-Aufruf (dispatch_ingest_source, pg_net).
// Pro 20-Minuten-Tick (seit 04.12.2026, vorher 5 Min. mit 8) höchstens so
// viele Quellen anstoßen.
//
// Seit 07.12.2026 gestaffelt: Gleichzeitig gestartete Läufe teilen sich Worker
// und damit deren CPU-Limit. Von 26 in einem Schwung gestarteten Läufen
// starben 12 mit 546 WORKER_RESOURCE_LIMIT; dieselben Quellen liefen einzeln in
// 5–19 s durch. 12 × 10 s bleiben unter dem Zeitlimit dieser Function (150 s);
// was nicht drankommt, ist beim nächsten Tick zuerst an der Reihe.
const MAX_DISPATCH_PER_TICK = 12;
const DISPATCH_GAP_MS = 10_000;
// Ein abgebrochener Lauf wird frühestens nach dieser Zeit wiederholt.
const RETRY_AFTER_KILL_MS = 60 * 60_000;
// Gleicher Schwellwert wie cleanup_stale_ingestion_runs().
const STALE_RUN_MS = 30 * 60_000;

Deno.serve(async (req) => {
  const unauthorized = await requireInternalAuth(req);
  if (unauthorized) return unauthorized;

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  );

  // "manual" (and any other type ingest-source's SUPPORTED_TYPES doesn't
  // cover) is excluded here, not just inside runIngestion() — otherwise a
  // manual-only source (e.g. the admin's single-URL-import placeholder)
  // gets attempted and fails every single cron run forever, purely as noise.
  const { data: sources, error } = await supabase
    .from("sources")
    .select("id, last_run_at, crawl_frequency_minutes, consecutive_failures")
    .eq("status", "active")
    .in("type", Array.from(SUPPORTED_TYPES))
    // Explizite Obergrenze statt PostgRESTs stillem 1000-Zeilen-Limit —
    // ansonsten würde der tägliche Cron-Lauf ab Zeile 1001 einfach
    // Quellen überspringen, ohne dass das irgendwo sichtbar wird.
    .limit(2000);

  if (error) {
    return jsonResponse({ error: `failed to load active sources: ${error.message}` }, 500);
  }

  // Architektur-Dokument Abschnitt 5.1: adaptives Crawl-Intervall. Bisher
  // wurde crawl_frequency_minutes von adjustCrawlFrequency() (siehe
  // ingest-source/index.ts) schon live kalibriert, aber NICHTS hier las den
  // Wert je — dieser tägliche Cron-Lauf holte trotzdem jede aktive Quelle,
  // egal ob sie sich seit Wochen nicht geändert hat oder stündlich
  // aktualisiert wird. Jetzt: eine Quelle ist "fällig", wenn last_run_at
  // fehlt (noch nie gelaufen) oder länger als crawl_frequency_minutes
  // zurückliegt (Default 1440 = täglich, deckt sich mit dem bisherigen
  // Cron-Rhythmus, wenn keine Kalibrierung vorliegt).
  const now = Date.now();
  const dueSources = (sources ?? []).filter(
    (s: SourceSchedule) => {
      if (!s.last_run_at) return true;
      const frequencyMs = effectiveFrequencyMinutes(s) * 60_000;
      return now - new Date(s.last_run_at).getTime() >= frequencyMs;
    },
  );
  const skippedNotDue = (sources ?? []).length - dueSources.length;

  // Quellen, für die gerade (z.B. aus dem vorigen 5-Minuten-Tick) noch ein
  // Lauf offen ist, nicht parallel ein zweites Mal starten.
  const { data: runningRows } = await supabase
    .from("ingestion_runs")
    .select("source_id")
    .eq("status", "running")
    .gte("started_at", new Date(now - STALE_RUN_MS).toISOString());
  const alreadyRunning = new Set((runningRows ?? []).map((r: { source_id: string }) => r.source_id));

  // Älteste zuerst (nie gelaufene ganz vorne): sonst belegen immer dieselben
  // Quellen am Anfang der Liste alle Worker, und der Rest kommt nie dran.
  const ordered = dueSources
    .filter((s: { id: string }) => !alreadyRunning.has(s.id))
    .sort((a: { last_run_at: string | null }, b: { last_run_at: string | null }) =>
      (a.last_run_at ? new Date(a.last_run_at).getTime() : 0) -
      (b.last_run_at ? new Date(b.last_run_at).getTime() : 0)
    );
  const frequencyById = new Map(
    ordered.map((s: SourceSchedule & { id: string }) => [s.id, effectiveFrequencyMinutes(s)]),
  );
  const ids = ordered.map((s: { id: string }) => s.id);
  const batch = ids.slice(0, MAX_DISPATCH_PER_TICK);
  const deferred = ids.length - batch.length;

  // Im Hintergrund, weil der Cron-Aufruf (pg_net) nur 5 s auf Antwort wartet.
  const dispatchAll = async () => {
    for (const [index, sourceId] of batch.entries()) {
      if (index > 0) await new Promise((resolve) => setTimeout(resolve, DISPATCH_GAP_MS));
      // Vor dem Lauf beanspruchen: last_run_at so setzen, dass die Quelle
      // nach RETRY_AFTER_KILL_MS wieder fällig wird. Ein regulär beendeter
      // Lauf überschreibt das in runIngestion() mit dem echten Zeitstempel;
      // ein abgebrochener Lauf wird dadurch nicht alle 5 Minuten neu gestartet.
      const frequencyMs = (frequencyById.get(sourceId) ?? 1440) * 60_000;
      const claimAt = Date.now() - Math.max(0, frequencyMs - RETRY_AFTER_KILL_MS);
      await supabase.from("sources").update({ last_run_at: new Date(claimAt).toISOString() }).eq("id", sourceId);
      // Eigener Edge-Function-Aufruf je Quelle (volles Zeitlimit pro Quelle).
      const { error: dispatchError } = await supabase.rpc("dispatch_ingest_source", { p_source_id: sourceId });
      if (dispatchError) console.error(`Start von ${sourceId} fehlgeschlagen: ${dispatchError.message}`);
    }
  };
  // deno-lint-ignore no-explicit-any
  (globalThis as any).EdgeRuntime.waitUntil(dispatchAll());

  return jsonResponse({
    total_active: (sources ?? []).length,
    due: ids.length,
    skipped_not_due: skippedNotDue,
    skipped_already_running: alreadyRunning.size,
    deferred_to_next_tick: deferred,
    dispatching: batch.length,
  });
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
