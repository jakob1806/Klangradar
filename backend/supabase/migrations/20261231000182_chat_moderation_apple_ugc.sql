-- Chat-Moderation gemäß App Review Guideline 1.2 (nutzergenerierte Inhalte):
--   1. Einzelne Chat-Nachrichten melden (report_chat_message)
--   2. Blockieren wirkt auch im Chat: keine Direktnachrichten mehr zwischen
--      blockierten Personen, Nachrichten blockierter Personen werden in
--      Gruppen ausgeblendet und lösen keine Mitteilung aus
--   3. Filter für anstößige Inhalte beim Senden (contains_objectionable_text)
-- Die Nutzungsbedingungen (§6/§7) versprechen das bereits.

-- 1) Filter ---------------------------------------------------------------
-- Bewusst kurze, eindeutige Liste (Beleidigungen, Slurs, Drohungen). Die
-- Prüfung normalisiert Groß-/Kleinschreibung, Umlaute und einfache
-- Leetspeak-Ersetzungen und sucht ganze Wörter bzw. Wortanfänge.
create or replace function public.contains_objectionable_text(p_text text)
returns boolean
language sql
immutable
set search_path to 'public'
as $$
  select coalesce(
    translate(
      replace(replace(replace(replace(lower(p_text), 'ä', 'ae'), 'ö', 'oe'), 'ü', 'ue'), 'ß', 'ss'),
      '013457@$',
      'oieastas'
    ) ~ (
      '(^|[^a-z])('
      -- Deutsch
      || 'hurensohn|hure|wichser|fotze|missgeburt|spast|spasti|schwuchtel|kanake|neger|nigger|'
      || 'judensau|kinderficker|ich bring dich um|ich toete dich|halt die fresse|'
      || 'arschloch|drecksau|schlampe|nutte|'
      -- Englisch
      || 'motherfucker|fuck you|cunt|faggot|retard|whore|slut|kill yourself|kys'
      || ')'
    ),
    false
  );
$$;

-- 2) Senden: Filter + Blockaden -----------------------------------------
create or replace function public.chat_send(p_conversation uuid, p_kind text, p_body text, p_event_id uuid default null::uuid, p_reply_to uuid default null::uuid, p_image_path text default null::text)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_id uuid; v_member record; v_is_group boolean;
begin
  if not is_chat_member(p_conversation) then raise exception 'not_member'; end if;
  if p_kind not in ('text', 'event', 'invite', 'image') then raise exception 'invalid_kind'; end if;
  if p_kind = 'text' and coalesce(btrim(p_body), '') = '' then raise exception 'empty'; end if;
  if p_kind in ('event', 'invite') and p_event_id is null then raise exception 'event_required'; end if;
  if p_kind = 'image' and (p_image_path is null or split_part(p_image_path, '/', 1) <> p_conversation::text) then
    raise exception 'image_required';
  end if;
  if contains_objectionable_text(p_body) then raise exception 'objectionable'; end if;

  select is_group into v_is_group from chat_conversations where id = p_conversation;
  if not coalesce(v_is_group, false) and exists (
    select 1 from chat_members cm
    join user_blocks b on (b.blocker_id = auth.uid() and b.blocked_id = cm.user_id)
                       or (b.blocker_id = cm.user_id and b.blocked_id = auth.uid())
    where cm.conversation_id = p_conversation and cm.user_id <> auth.uid()
  ) then
    raise exception 'blocked';
  end if;

  if p_reply_to is not null and not exists (select 1 from chat_messages where id = p_reply_to and conversation_id = p_conversation) then
    p_reply_to := null;
  end if;
  insert into chat_messages (conversation_id, sender_id, kind, body, event_id, reply_to, image_path)
  values (p_conversation, auth.uid(), p_kind, nullif(btrim(coalesce(p_body, '')), ''), p_event_id, p_reply_to,
          case when p_kind = 'image' then p_image_path end)
  returning id into v_id;
  update chat_conversations set last_message_at = now() where id = p_conversation;
  update chat_members set last_read_at = now(), typing_until = null where conversation_id = p_conversation and user_id = auth.uid();
  for v_member in
    select cm.user_id from chat_members cm
    where cm.conversation_id = p_conversation and cm.user_id <> auth.uid() and not cm.muted
      and not exists (select 1 from user_blocks b where b.blocker_id = cm.user_id and b.blocked_id = auth.uid())
  loop
    perform notify_chat(v_member.user_id, auth.uid(), v_id, p_event_id);
  end loop;
  return v_id;
end; $function$;

-- 3) Verlauf: Nachrichten blockierter Personen ausblenden ---------------
create or replace function public.chat_thread(p_conversation uuid, p_before timestamp with time zone default null::timestamp with time zone, p_limit integer default 60)
 returns table(id uuid, sender_id uuid, sender_name text, sender_avatar text, kind text, body text, created_at timestamp with time zone, deleted boolean, event_id uuid, slug text, title text, start_datetime timestamp with time zone, venue_name text, image_url text, reactions jsonb, reply_to uuid, reply_body text, reply_sender text, image_path text)
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select m.id, m.sender_id, p.display_name, p.avatar_url, m.kind, m.body, m.created_at, m.deleted_at is not null,
         e.id, e.slug, e.title, e.start_datetime, v.name, coalesce(e.image_urls[1], v.photo_url),
         coalesce((select jsonb_agg(jsonb_build_object('user_id', r.user_id, 'emoji', r.emoji)) from chat_reactions r where r.message_id = m.id), '[]'::jsonb),
         m.reply_to,
         case when rm.deleted_at is not null then 'Nachricht gelöscht'
              when rm.kind = 'image' then coalesce('📷 ' || rm.body, '📷 Foto')
              when rm.kind in ('event', 'invite') then coalesce(re.title, 'Konzert')
              else left(rm.body, 160) end,
         rp.display_name,
         case when m.deleted_at is null then m.image_path end
  from chat_messages m
  left join profiles p on p.id = m.sender_id
  left join events e on e.id = m.event_id
  left join venues v on v.id = e.venue_id
  left join chat_messages rm on rm.id = m.reply_to
  left join events re on re.id = rm.event_id
  left join profiles rp on rp.id = rm.sender_id
  where m.conversation_id = p_conversation and is_chat_member(p_conversation)
    and (p_before is null or m.created_at < p_before)
    and not exists (select 1 from user_blocks b where b.blocker_id = auth.uid() and b.blocked_id = m.sender_id)
  order by m.created_at desc
  limit least(greatest(coalesce(p_limit, 60), 1), 200);
$function$;

-- 4) Nachricht melden ---------------------------------------------------
-- Landet in user_reports (wie Profil-Meldungen), damit sie in derselben
-- Moderationsliste auftaucht; die Nachricht wird als Kontext mitgespeichert.
create or replace function public.report_chat_message(p_message uuid, p_reason text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_msg record; v_reason text := lower(coalesce(nullif(btrim(p_reason), ''), 'other'));
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select m.id, m.conversation_id, m.sender_id, m.kind, m.body, m.image_path into v_msg
  from chat_messages m where m.id = p_message;
  if v_msg.id is null or not is_chat_member(v_msg.conversation_id) then raise exception 'not_found'; end if;
  if v_msg.sender_id = auth.uid() then raise exception 'own_message'; end if;
  insert into user_reports(reporter_id, reported_id, reason, message)
  -- user_reports.reason erlaubt nur spam|inappropriate|impersonation|other;
  -- andere Gründe (z. B. harassment) landen als inappropriate, der
  -- ursprüngliche Grund steht im Meldungstext.
  values (auth.uid(), v_msg.sender_id,
          case when v_reason in ('spam', 'inappropriate', 'impersonation', 'other') then v_reason else 'inappropriate' end,
          case when v_reason in ('spam', 'inappropriate', 'impersonation', 'other') then '' else '[' || left(v_reason, 40) || '] ' end
          || 'Chat-Nachricht ' || v_msg.id::text || ' (' || v_msg.kind || '): '
          || coalesce(left(v_msg.body, 1000), '') || coalesce(' [Bild: ' || v_msg.image_path || ']', ''));
end; $function$;

revoke all on function public.report_chat_message(uuid, text) from public, anon;
grant execute on function public.report_chat_message(uuid, text) to authenticated;
grant execute on function public.contains_objectionable_text(text) to authenticated;
