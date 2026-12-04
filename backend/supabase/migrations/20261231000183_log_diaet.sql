-- Erstellt von Claude Code (Nutzerwunsch 01.12.2026: Supabase meldet im
-- Free-Plan Log Ingestion 4,61 / 1 GB und Egress 4,28 / 5 GB, Einschränkung
-- des Projekts droht am 11.12.2026; kein Abo abschließen).
--
-- Befund: Die Logs entstehen fast vollständig durch die Hintergrund-Jobs.
-- Jeder Lauf ruft per pg_net eine Edge Function auf, die ihrerseits viele
-- REST-Anfragen stellt; jede davon landet in den Logs (Cron, Function,
-- API-Gateway, Postgres). Die Entlastungen vom 30.10. (#415) und 11.11.
-- (20261231000170_supabase_kontingent.sql) reichen nicht aus.
--
-- Maßnahmen (alles umkehrbar, siehe Abschnitt "Rückgängig machen" unten):
--  1. Reine Nachhol-Anreicherungen pausieren (KI-Biografien, Profile,
--     Social Links, Programmhefte, Werkeinführungen, Werkdauern, Kataloge,
--     Künstlerfotos). Der Bestand ist laut #415 weitgehend abgearbeitet.
--  2. Anreicherungen, die NEUE Konzerte betreffen (Bilder, Preise,
--     Referenzen), laufen weiter, aber nur noch alle 2 Stunden.
--  3. Benachrichtigungs- und Kandidaten-Jobs rufen ihre Edge Function nur
--     noch auf, wenn es tatsächlich etwas Neues gibt (Vorab-Prüfung in SQL,
--     kostet keine Logs außerhalb der Datenbank).
--  4. Import-Takt (daily-ingestion) von 5 auf 20 Minuten; dafür stößt
--     run-all-sources pro Takt 24 statt 8 Quellen an (gleicher Durchsatz).
--
-- Fehlende Jobs werden übersprungen (z.B. bei `supabase db reset` in CI).

-- 1. Pausieren
do $$
declare
  r record;
begin
  for r in
    select jobid, jobname from cron.job where jobname = any (array[
      'person-ai-biography-enrichment',
      'ensemble-ai-biography-enrichment',
      'venue-ai-biography-enrichment',
      'person-profile-enrichment',
      'ensemble-profile-enrichment',
      'venue-profile-enrichment',
      'work-profile-enrichment',
      'social-links-research',
      'find-program-booklets',
      'booklet-work-facts',
      'work-introductions',
      'work-duration-enrichment',
      'work-composer-enrichment',
      'composer-work-catalog-sync',
      'harvest-artist-photos'
    ])
  loop
    perform cron.alter_job(r.jobid, active := false);
  end loop;
end $$;

-- 2. + 4. Seltener
do $$
declare
  r record;
  plan constant jsonb := '{
    "image-enrichment":                 "12 */2 * * *",
    "person-image-enrichment-priority": "36 */2 * * *",
    "event-price-enrichment":           "48 1-23/2 * * *",
    "event-reference-enrichment":       "24 1-23/2 * * *",
    "daily-ingestion":                  "2-59/20 * * * *"
  }';
begin
  for r in select jobid, jobname from cron.job where plan ? jobname loop
    perform cron.alter_job(r.jobid, schedule := plan->>r.jobname);
  end loop;
end $$;

-- 3. Nur aufrufen, wenn es Arbeit gibt. Die Fenster sind etwas länger als
-- der 15-Minuten-Takt, damit jede Änderung mindestens einmal erfasst wird;
-- die Functions selbst schauen weiterhin 3 Tage zurück.
do $$
declare
  r record;
  plan constant jsonb := jsonb_build_object(
    'notify-changes',
      $c$select run_notify_changes()
         where exists (select 1 from event_changes
                       where changed_at >= now() - interval '20 minutes')$c$,
    'notify-followed-entity-events',
      $c$select run_notify_followed_entity_events()
         where exists (select 1 from events
                       where status = 'scheduled'
                         and created_at >= now() - interval '20 minutes')$c$,
    -- Neue Kandidaten sofort, unklare höchstens einmal am Tag erneut.
    'entity-candidate-resolution',
      $c$select run_entity_candidate_resolution()
         where exists (select 1 from entity_candidates
                       where status = 'pending'
                         and entity_type in ('person', 'ensemble')
                         and (ai_last_checked_at is null
                              or ai_last_checked_at < now() - interval '1 day'))$c$
  );
begin
  for r in select jobid, jobname from cron.job where plan ? jobname loop
    perform cron.alter_job(r.jobid, command := plan->>r.jobname);
  end loop;
end $$;

-- Rückgängig machen (im SQL Editor), z.B. KI-Biografien wieder an:
--   select cron.alter_job(jobid, active := true)
--   from cron.job where jobname = 'person-ai-biography-enrichment';
