-- Rate-Limits für öffentlich erreichbare Edge Functions (klangradar-coach,
-- wallet-pass). Festes Zeitfenster je Bucket und Aufrufer; gelesen und
-- geschrieben wird nur mit dem Service-Role-Key.
create table if not exists public.edge_rate_limits (
  bucket text not null,
  subject text not null,
  window_start timestamptz not null,
  hits integer not null default 1,
  primary key (bucket, subject, window_start)
);
create index if not exists edge_rate_limits_window_idx on public.edge_rate_limits (window_start);
-- Bewusst ohne Policy: über die API kommt niemand an die Zähler.
alter table public.edge_rate_limits enable row level security;
revoke all on public.edge_rate_limits from anon, authenticated;

-- Zählt einen Aufruf; true = innerhalb des Limits.
create or replace function public.consume_rate_limit(p_bucket text, p_subject text, p_limit integer, p_window_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_start timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_hits integer;
begin
  insert into edge_rate_limits as r (bucket, subject, window_start)
  values (p_bucket, p_subject, v_start)
  on conflict (bucket, subject, window_start) do update set hits = r.hits + 1
  returning hits into v_hits;

  -- Aufräumen nebenbei statt eigenem Cron-Job (hält die Log-Menge klein).
  if v_hits = 1 and random() < 0.02 then
    delete from edge_rate_limits where window_start < now() - interval '2 days';
  end if;

  return v_hits <= p_limit;
end;
$$;
revoke all on function public.consume_rate_limit(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, text, integer, integer) to service_role;
