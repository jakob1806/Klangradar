-- Erstellt von Claude Code (11.12.2026): Supabase-Free-Plan weiter über
-- Kontingent (Logs 6,9/1 GB, Egress 6,4/5 GB), Kulanzfrist abgelaufen.
-- Hauptverursacher live: 471 Importläufe/Tag, weil 24 Quellen stündlich
-- liefen. run-all-sources hält jetzt mindestens 12 h Abstand je Quelle
-- (schedule.ts). Der Anstoß selbst muss daher nicht mehr alle 20 Minuten
-- laufen: stündlich reicht.
-- Rückgängig: cron.alter_job(..., schedule := '2-59/20 * * * *').
do $$
declare r record;
begin
  for r in select jobid from cron.job where jobname = 'daily-ingestion' loop
    perform cron.alter_job(r.jobid, schedule := '2 * * * *');
  end loop;
end $$;
