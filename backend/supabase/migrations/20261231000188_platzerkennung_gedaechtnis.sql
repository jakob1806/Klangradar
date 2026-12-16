-- Gedächtnis der Platzerkennung (16.12.2026): Korrigiert jemand nach dem
-- Ticket-Scan einen Wert, lernt die App die Bezeichnung davor („Stuhl“ =
-- Platz). Gespeichert wird nur Bezeichnung + Art (+ Ticketanbieter), nie
-- Werte oder Ticketdaten. Ab zwei Personen gilt eine Bezeichnung für alle.

create table if not exists public.seat_label_learnings (
  user_id uuid not null references auth.users(id) on delete cascade,
  label text not null check (char_length(label) between 2 and 20 and label ~ '^[a-zäöüß-]+$'),
  kind text not null check (kind in ('area', 'row', 'seat', 'entrance', 'floor', 'category')),
  provider text,
  created_at timestamptz not null default now(),
  primary key (user_id, label, kind)
);
alter table public.seat_label_learnings enable row level security;

create or replace function public.learn_seat_label(p_label text, p_kind text, p_provider text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  if (select count(*) from seat_label_learnings where user_id = auth.uid()) >= 100 then return; end if;
  insert into seat_label_learnings (user_id, label, kind, provider)
  values (auth.uid(), lower(trim(p_label)), p_kind, left(p_provider, 30))
  on conflict do nothing;
end;
$$;
revoke all on function public.learn_seat_label(text, text, text) from public, anon;
grant execute on function public.learn_seat_label(text, text, text) to authenticated;

-- Je Bezeichnung die häufigste Art, sobald mindestens zwei Personen sie gelernt haben.
create or replace function public.seat_label_dictionary()
returns table (label text, kind text, votes bigint)
language sql stable security definer set search_path = public as $$
  select distinct on (label) label, kind, count(*) votes
  from seat_label_learnings
  group by label, kind
  having count(*) >= 2
  order by label, count(*) desc
$$;
revoke all on function public.seat_label_dictionary() from public;
grant execute on function public.seat_label_dictionary() to anon, authenticated;
