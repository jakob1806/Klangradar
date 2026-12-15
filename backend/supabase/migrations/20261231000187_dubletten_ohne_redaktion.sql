-- Dubletten ohne Redaktion zusammenführen (Nutzerwunsch 15.12.2026).
--  * Zusammenführen in eine gemeinsame Funktion merge_event_pair ausgelagert.
--  * Automatik: sichere Prüffälle (gleiche Uhrzeit, Score ≥ 0,7) direkt.
--  * App: angemeldete Nutzer sehen mögliche Doppel-Einträge am selben Tag
--    und Ort und führen sie sofort zusammen (protokolliert, max. 30/Tag,
--    rückgängig über die Redaktion bzw. 24 h durch den Nutzer selbst).
--  * Programme aller kommenden Termine neu abgleichen (Werkerkennung hielt
--    "Suite Nr. 1" und "Suite Nr. 2 op. 43" bzw. "Sinfonie Nr. 4/7" für gleich).

alter table public.event_duplicate_log add column if not exists merged_by uuid references auth.users(id) on delete set null;

create or replace function public.merge_event_pair(p_keep uuid, p_drop uuid, p_score numeric, p_reasons text[], p_user uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  k events%rowtype;
  d events%rowtype;
  v_filled text[];
begin
    select * into k from events where id = p_keep;
    select * into d from events where id = p_drop;
    -- Redaktionell gesperrte Programme nicht anfassen; der gesperrte Termin
    -- bleibt in jedem Fall stehen.
    if d.program_locked_at is not null and k.program_locked_at is null then
      select * into k from events where id = p_drop;
      select * into d from events where id = p_keep;
    end if;

    v_filled := '{}';
    if k.description_de is null and d.description_de is not null then v_filled := array_append(v_filled, 'description_de'); end if;
    if k.price_min is null and d.price_min is not null then v_filled := array_append(v_filled, 'price_min'); end if;
    if k.price_max is null and d.price_max is not null then v_filled := array_append(v_filled, 'price_max'); end if;
    if k.ticket_url is null and d.ticket_url is not null then v_filled := array_append(v_filled, 'ticket_url'); end if;
    if k.end_datetime is null and d.end_datetime is not null then v_filled := array_append(v_filled, 'end_datetime'); end if;
    if coalesce(cardinality(k.image_urls), 0) = 0 and coalesce(cardinality(d.image_urls), 0) > 0 then v_filled := array_append(v_filled, 'image_urls'); end if;
    if k.primary_image_id is null and d.primary_image_id is not null then v_filled := array_append(v_filled, 'primary_image_id'); end if;
    -- Titel komplett in Großbuchstaben ("UN BALLO IN MASCHERA") durch die
    -- normal geschriebene Variante der anderen Quelle ersetzen.
    if k.title = upper(k.title) and k.title <> lower(k.title) and d.title <> upper(d.title) then
      v_filled := array_append(v_filled, 'title');
    end if;

    update events set
      description_de = coalesce(k.description_de, d.description_de),
      price_min = coalesce(k.price_min, d.price_min),
      price_max = coalesce(k.price_max, d.price_max),
      ticket_url = coalesce(k.ticket_url, d.ticket_url),
      end_datetime = coalesce(k.end_datetime, d.end_datetime),
      image_urls = case when coalesce(cardinality(k.image_urls), 0) = 0 then d.image_urls else k.image_urls end,
      primary_image_id = coalesce(k.primary_image_id, d.primary_image_id),
      title = case when 'title' = any(v_filled) then d.title else k.title end,
      updated_at = now()
    where id = k.id;

    -- Programm und Besetzung nur übernehmen, wenn der behaltene Termin keine hat.
    if not exists (select 1 from event_works where event_id = k.id) and exists (select 1 from event_works where event_id = d.id) then
      insert into event_works (event_id, work_id, position, after_intermission)
      select k.id, work_id, position, after_intermission from event_works where event_id = d.id
      on conflict do nothing;
      v_filled := array_append(v_filled, 'event_works');
    end if;
    if not exists (select 1 from event_participants where event_id = k.id) and exists (select 1 from event_participants where event_id = d.id) then
      insert into event_participants (event_id, person_id, ensemble_id, role, role_label, display_order)
      select k.id, person_id, ensemble_id, role, role_label, display_order from event_participants where event_id = d.id
      on conflict do nothing;
      v_filled := array_append(v_filled, 'event_participants');
    end if;
    -- Favoriten/Merklisten wandern mit, damit niemand einen Termin verliert.
    update favorites f set event_id = k.id
     where f.event_id = d.id and not exists (select 1 from favorites g where g.event_id = k.id and g.user_id = f.user_id);

    update events set status = 'draft', review_status = 'rejected', duplicate_of = k.id, updated_at = now()
     where id = d.id;

    insert into event_duplicate_log (kept_id, dropped_id, score, reasons, filled_fields, merged_by)
    values (k.id, d.id, p_score, p_reasons, v_filled, p_user);
    update duplicate_candidates set status = 'merged', reviewed_at = now()
     where status = 'pending' and (event_a_id, event_b_id) in ((k.id, d.id), (d.id, k.id));

    return k.id;
end;
$$;
revoke all on function public.merge_event_pair(uuid, uuid, numeric, text[], uuid) from public, anon, authenticated;

create or replace function public.resolve_event_duplicates()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_merged int := 0;
  v_flagged int := 0;
  v_dropped uuid[] := '{}';
  v_drop uuid;
  v_kept uuid;
begin
  for r in
    select p.*,
      -- Behalten wird: höherer Quellen-Rang, dann mehr Programm/Besetzung,
      -- dann der ältere Eintrag.
      case when (source_priority(ea.source_id), ra.richness, eb.created_at, eb.id::text)
              >= (source_priority(eb.source_id), rb.richness, ea.created_at, ea.id::text)
           then p.a_id else p.b_id end keep_id
    from event_duplicate_pairs() p
    join events ea on ea.id = p.a_id
    join events eb on eb.id = p.b_id
    cross join lateral (select (select count(*) from event_works w where w.event_id = ea.id)
                             + (select count(*) from event_participants x where x.event_id = ea.id) richness) ra
    cross join lateral (select (select count(*) from event_works w where w.event_id = eb.id)
                             + (select count(*) from event_participants x where x.event_id = eb.id) richness) rb
    order by p.action, p.score desc
  loop
    -- 15.12.2026: sichere Prüffälle (Score ≥ 0,7) ohne Redaktion zusammenführen.
    -- Nur bei gleicher Uhrzeit: versetzte Termine können zwei Vorstellungen sein.
    if r.action = 'review' and not (r.score >= 0.7 and 'gleiche Zeit' = any(r.reasons)) then
      if not exists (
        select 1 from duplicate_candidates c
        where (c.event_a_id, c.event_b_id) in ((r.a_id, r.b_id), (r.b_id, r.a_id))
      ) then
        insert into duplicate_candidates (event_a_id, event_b_id, similarity_score, status, reasons)
        values (r.a_id, r.b_id, r.score, 'pending', r.reasons);
        v_flagged := v_flagged + 1;
      end if;
      continue;
    end if;

    -- Ketten: ein schon ausgeblendeter Termin wird nicht nochmal verarbeitet.
    if r.a_id = any(v_dropped) or r.b_id = any(v_dropped) then continue; end if;
    -- Von der Redaktion als "keine Dublette" verworfen -> respektieren.
    if exists (
      select 1 from duplicate_candidates c
      where (c.event_a_id, c.event_b_id) in ((r.a_id, r.b_id), (r.b_id, r.a_id)) and c.status = 'dismissed'
    ) then continue; end if;

    v_kept := merge_event_pair(r.keep_id, case when r.keep_id = r.a_id then r.b_id else r.a_id end, r.score, r.reasons);
    v_drop := case when v_kept = r.a_id then r.b_id else r.a_id end;
    v_dropped := array_append(v_dropped, v_drop);
    v_merged := v_merged + 1;
  end loop;

  return jsonb_build_object('merged', v_merged, 'flagged', v_flagged);
end;
$$;
revoke all on function public.resolve_event_duplicates() from public, anon, authenticated;

-- Mögliche Doppel-Einträge zu einem Termin: selber Tag, selber/ähnlicher Ort.
create or replace function public.event_duplicate_suggestions(p_event_id uuid)
returns table (id uuid, slug text, title text, start_datetime timestamptz, venue_name text, image_url text, likely boolean)
language sql stable security definer set search_path = public as $$
  with me as (
    select e.*, v.name venue_name from events e join venues v on v.id = e.venue_id where e.id = p_event_id
  )
  select o.id, o.slug, o.title, o.start_datetime, v.name, coalesce(o.image_urls[1], v.photo_url),
         abs(extract(epoch from o.start_datetime - me.start_datetime)) <= 15 * 60
  from me
  join events o on o.id <> me.id
   and o.duplicate_of is null
   and o.status in ('scheduled', 'sold_out', 'cancelled', 'postponed')
   and (o.start_datetime at time zone 'Europe/Berlin')::date = (me.start_datetime at time zone 'Europe/Berlin')::date
  join venues v on v.id = o.venue_id
  where o.venue_id = me.venue_id
     or similarity(lower(v.name), lower(me.venue_name)) >= 0.6
  order by 7 desc, abs(extract(epoch from o.start_datetime - me.start_datetime))
  limit 10
$$;
revoke all on function public.event_duplicate_suggestions(uuid) from public, anon;
grant execute on function public.event_duplicate_suggestions(uuid) to authenticated;

-- Nutzer führt zwei Termine zusammen. Gibt die ID des behaltenen Termins zurück.
create or replace function public.user_merge_events(p_event_id uuid, p_other_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  a events%rowtype;
  b events%rowtype;
  v_keep uuid;
begin
  if auth.uid() is null then raise exception 'Bitte anmelden'; end if;
  if (select count(*) from event_duplicate_log where merged_by = auth.uid() and created_at > now() - interval '1 day') >= 30 then
    raise exception 'Heute schon viele Zusammenführungen – bitte morgen weiter';
  end if;
  select * into a from events where id = p_event_id and duplicate_of is null;
  select * into b from events where id = p_other_id and duplicate_of is null;
  if a.id is null or b.id is null or a.id = b.id then raise exception 'Termin nicht gefunden'; end if;
  if (a.start_datetime at time zone 'Europe/Berlin')::date <> (b.start_datetime at time zone 'Europe/Berlin')::date then
    raise exception 'Nur Termine am selben Tag lassen sich zusammenführen';
  end if;
  if a.venue_id <> b.venue_id and similarity(
       lower((select name from venues where id = a.venue_id)), lower((select name from venues where id = b.venue_id))) < 0.6 then
    raise exception 'Nur Termine am selben Ort lassen sich zusammenführen';
  end if;
  -- Behalten: höherer Quellen-Rang, dann mehr Programm/Besetzung.
  v_keep := case when (source_priority(a.source_id),
                       (select count(*) from event_works where event_id = a.id) + (select count(*) from event_participants where event_id = a.id))
                   >= (source_priority(b.source_id),
                       (select count(*) from event_works where event_id = b.id) + (select count(*) from event_participants where event_id = b.id))
                 then a.id else b.id end;
  return merge_event_pair(v_keep, case when v_keep = a.id then b.id else a.id end, 1.0,
                          array['von Nutzer:in zusammengeführt'], auth.uid());
end;
$$;
revoke all on function public.user_merge_events(uuid, uuid) from public, anon;
grant execute on function public.user_merge_events(uuid, uuid) to authenticated;

-- Eigene Zusammenführung innerhalb von 24 h zurücknehmen.
create or replace function public.user_undo_event_merge(p_kept_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare l event_duplicate_log%rowtype;
begin
  select * into l from event_duplicate_log
   where kept_id = p_kept_id and merged_by = auth.uid() and created_at > now() - interval '1 day'
   order by created_at desc limit 1;
  if l.id is null then raise exception 'Nichts zum Zurücknehmen'; end if;
  update events set status = 'scheduled', review_status = 'published', duplicate_of = null, updated_at = now()
   where id = l.dropped_id and duplicate_of = l.kept_id;
  insert into duplicate_candidates (event_a_id, event_b_id, similarity_score, status, reasons, reviewed_by, reviewed_at)
  values (l.kept_id, l.dropped_id, l.score, array_append(l.reasons, 'Zusammenführung zurückgenommen'), 'dismissed', auth.uid(), now());
  delete from event_duplicate_log where id = l.id;
end;
$$;
revoke all on function public.user_undo_event_merge(uuid) from public, anon;
grant execute on function public.user_undo_event_merge(uuid) to authenticated;

-- Philharmoniker-Programme mit korrigierter Werkerkennung neu holen.
update events set mphil_detail_synced_at = null, mphil_detail_sync_error = null
 where start_datetime >= now() and mphil_detail_synced_at is not null and program_locked_at is null;

select public.resolve_event_duplicates();
