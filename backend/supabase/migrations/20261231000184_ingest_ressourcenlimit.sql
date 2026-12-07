-- Erstellt von Claude Code (07.12.2026): Datenquellen schlagen dauerhaft fehl.
--
-- Befund (live): täglich 600+ gescheiterte Importläufe.
--  a) 350-520 davon: Edge Function wird mit 546 WORKER_RESOURCE_LIMIT beendet,
--     weil der Import Saalfotos (3840 px) dekodierte. Behoben im Code
--     (ingest-source/write.ts); hier nur ehrliche Fehlermeldung und Zählung.
--  b) Geändertes Markup bei 9 Quellen -> neue Selektoren.
--  c) Doppelt angelegte bzw. eingestellte Quellen -> pausiert.
-- Das Vault-Secret internal_function_secret (Ursache im September) ist intakt.

-- a) Abgebrochene Läufe zählen jetzt als Fehlschlag der Quelle. Bisher blieb
-- consecutive_failures auf 0, der Abbruch war in der Quellenliste unsichtbar.
create or replace function public.cleanup_stale_ingestion_runs()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare affected integer;
begin
  with stale as (
    update public.ingestion_runs
    set status = 'failed', finished_at = now(),
        errors = coalesce(errors, '[]'::jsonb) || jsonb_build_array(
          'Import wurde vorzeitig beendet (Zeit-, CPU- oder Speicherlimit der Edge Function); der nächste Lauf setzt beim letzten Zwischenstand fort')
    where status = 'running' and started_at < now() - interval '30 minutes'
    returning source_id, started_at
  ), counted as (
    update public.sources s
    set consecutive_failures = coalesce(s.consecutive_failures, 0) + 1
    where s.id in (
      select st.source_id from stale st
      -- Lief die Quelle seitdem erfolgreich, ist der alte Abbruch überholt.
      where s.last_success_at is null or s.last_success_at < st.started_at)
    returning 1
  )
  select count(*) into affected from stale;
  return affected;
end;
$$;

-- b) Neue Selektoren, gegen die echten Seiten vom 07.12.2026 geprüft.
-- writeOffset/httpCache zurücksetzen, damit der nächste Lauf voll einliest.
update public.sources s
set config = (coalesce(s.config, '{}'::jsonb) - 'httpCache' || p.patch || '{"writeOffset": 0}'::jsonb),
    consecutive_failures = 0
from (values
  -- Tölzer Knabenchor
  ('cd58728d-b7d3-4517-9c89-2518a8dea676'::uuid, $j${
    "dateSelector": "time.event-card__date", "dateAttribute": "datetime",
    "timeSelector": ".event-card__time", "venueSelector": ".event-card__venue",
    "venueStripPattern": "^München:\\s*|,.*$"}$j$::jsonb),
  -- Volksoper Wien
  ('59a21eed-0f77-4e82-8c48-9f12cf30b9bf', $j${
    "itemSelector": "article.event-list-item", "dateSelector": "time.event-date",
    "dateAttribute": "datetime", "timeSelector": ".event-date-time span",
    "urlSelector": ".event-title a[href]", "descriptionSelector": ".event-description",
    "externalIdWithDate": true, "venueNameMap": {"Volksoper": "Volksoper Wien"}}$j$),
  -- Radialsystem
  ('55b884bb-5f41-4976-abaa-53a64fed3072', $j${
    "dateSelector": ".the-date .from-desktop .dateblock"}$j$),
  -- Concerti München
  ('d6e1e5ad-a941-40c8-b04a-a2b8f11b855e', $j${
    "titleSelector": "h3 a", "urlSelector": "h3 a", "dateSelector": "p.m0",
    "venueSelector": "a.dont-follow", "externalIdWithDate": true}$j$),
  -- Bayerische Staatsoper via Concerti
  ('55505198-f7b8-4f51-b7b7-5ca6c3748e68', $j${
    "titleSelector": "h3 a", "urlSelector": "h3 a", "dateSelector": "p.m0",
    "externalIdWithDate": true}$j$),
  -- IN-Muenchen (nur Klassik)
  ('81aef25b-59db-4408-af50-cd8a0bb4996c', $j${
    "itemSelector": ".event-list .teaser-item", "dateSelector": ".date__when",
    "titleSelector": ".title", "urlSelector": "a.title", "venueSelector": ".location__link",
    "externalIdWithDate": true, "venueStripPattern": "^[^:]+:\\s*",
    "venueNameMap": {
      "Gasteig HP8 - Isarphilharmonie": "Isarphilharmonie (Gasteig HP8)",
      "Gasteig HP8 - Saal X": "Saal X im Gasteig HP8",
      "Residenz Herkulessaal": "Herkulessaal der Residenz",
      "TonHalle": "TonHalle München",
      "Bürgersaalkirche München": "Bürgersaal München",
      "Bergson Elektra Tonquartier": "Bergson Kunstkraftwerk – Elektra Tonquartier",
      "Hochschule für Musik und Theater": "Hochschule für Musik und Theater München",
      "Johannissaal im Schloss Nymphenburg": "Schloss Nymphenburg",
      "Frauenkirche": "Frauenkirche (Dom zu Unserer Lieben Frau)",
      "Jesuitenkirche St. Michael": "St. Michael",
      "Matthäuskirche": "St. Matthäus",
      "Schwere Reiter": "schwere reiter",
      "Stadthalle Germering - Orlandosaal": "Stadthalle Germering"}}$j$),
  -- Cuvilliés-Theater (Seite von IN-München; Schauspiel ausfiltern)
  ('f435cd76-5a4d-45f3-b697-906d3ea48ca3', $j${
    "itemSelector": ".event-list .teaser-item", "dateSelector": ".date__when",
    "titleSelector": ".title", "urlSelector": "a.title", "externalIdWithDate": true,
    "tagsSelector": ".event-genre__tag",
    "includeIfTagContains": ["klassik", "oper", "konzert", "musik"]}$j$),
  -- Hochschule für Musik Hanns Eisler (Detail-Link)
  ('bb61deff-d51e-48a6-9fa3-8c9949c2f42a', $j${
    "urlSelector": "a.c-button[href*=\"/detail/event/\"]"}$j$),
  -- Pierre Boulez Saal: Termine stehen im normalen HTML, Rendern unnötig
  ('eebb6302-30da-48a8-8ff5-92eaf77f1dad', $j${"renderJs": false}$j$)
) as p(id, patch)
where s.id = p.id;

-- c) Pausieren (umkehrbar: status = 'active'):
--  - Hanns Eisler "Veranstaltungen (Scrape)": leitet auf dieselbe Seite wie
--    die Hauptquelle um, ohne feste Spielstätte.
--  - Wiener Symphoniker "Kalender": gleicher Inhalt wie die Hauptquelle, nie erfolgreich.
--  - Münchener Biennale: Kalenderseite abgeschaltet, nächste Ausgabe 2028.
update public.sources set status = 'paused'
where id in (
  '10cd5263-24b3-4fd6-8014-c168b392ddea',
  'f03a43b8-3ddb-47f7-b932-cc1617a130d7',
  '08862376-f7af-4018-955b-1acc77a164a7'
);
