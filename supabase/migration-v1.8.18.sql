-- ============================================================================
--  선데이프리다이빙 PWA — v1.8.18 마이그레이션
--  같은 날짜 · 같은 시간대 · 같은 장소의 일정을 수업채팅 한 방으로 묶는다
--
--  · 예) 2026-12-30 14:00 딥스테이션
--        '14:00 딥스 개인트레이닝 암갈란님' + '14:00 딥스 자율연습 마랄, 유지운, 박인옥님'
--        두 일정이 달력·일정 목록에는 그대로 나뉘어 있어도, 수업채팅은 한 방을 함께 쓴다.
--
--  · 기준 : chat_slot_key(class_date, start_time, location) = '날짜|시각|장소(정규화)'
--      - 장소 정규화(chat_location_key)
--          '딥스' / '딥스테이션' / 'deepstation'  → '딥스테이션'
--          '잠실' / '잠실 제1수영장 다이빙풀'        → '잠실'
--          'k26'                                    → 'K26'
--          그 밖에는 앞뒤 공백·중복 공백을 정리한 소문자 그대로
--      - 장소가 비었거나 '미정…' 으로 시작하면 묶지 않는다 (slot_key = null → 예전처럼 일정별 방)
--      - 시작 시각이 비었거나 HH:MM 형식이 아니면 묶지 않는다
--
--  · 참여자(is_schedule_participant) : 묶음 안의 '어느 일정'에라도
--        ① 수업 신청(schedule_registrations) ② 일정 제목에 내 이름 ③ 강사 초대(chat_room_invites)
--      이면 그 묶음 채팅방에 들어올 수 있다. (v1.8.9의 같은 슬롯 참여자 규칙을 다른 일정이 아니라
--      같은 묶음 방 하나로 모은 것 — v1.8.13의 초대·이름·신청 기준은 그대로 지킨다.)
--
--  · 이미 만들어 둔 방(schedule_id 별 1개)은 slot_key 를 채워 넣고, 같은 slot_key 방이 둘 이상이면
--      메시지를 한 방으로 옮긴 뒤 빈 방을 지운다 (메시지는 하나도 잃지 않는다).
--  · migration-v1.8.13.sql 의 수업채팅 부분(초대 표 chat_room_invites · 초대 RPC 2종)을 포함한다.
--      → 1.8.13 은 따로 적용하지 않아도 됩니다. 1.8.13 을 먼저/나중에 적용했다면
--        이 파일(v1.8.18)을 마지막에 다시 실행해야 같은 슬롯 묶음 규칙이 유지됩니다.
--  · 여러 번 실행해도 안전합니다.
-- ============================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. 장소·슬롯 정규화 함수
-- ---------------------------------------------------------------------------
create or replace function public.chat_location_key(p_location text)
returns text
language sql
immutable
as $$
  select case
    when x.p = '' then ''
    when x.p like '미정%' then ''
    when lower(x.p) in ('딥스', '딥스테이션', 'deepstation') then '딥스테이션'
    when lower(x.p) in ('잠실', '잠실 제1수영장 다이빙풀', '잠실제1수영장다이빙풀') then '잠실'
    when lower(x.p) = 'k26' then 'K26'
    else lower(x.p)
  end
  from (select btrim(regexp_replace(coalesce(p_location, ''), '\s+', ' ', 'g')) as p) x;
$$;

create or replace function public.chat_slot_key(p_class_date date, p_start_time text, p_location text)
returns text
language sql
stable
as $$
  select case
    when p_class_date is null then null
    when coalesce(btrim(p_start_time), '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then null
    when public.chat_location_key(p_location) = '' then null
    else to_char(p_class_date, 'YYYY-MM-DD') || '|' || btrim(p_start_time) || '|' || public.chat_location_key(p_location)
  end;
$$;

grant execute on function public.chat_location_key(text) to authenticated;
grant execute on function public.chat_slot_key(date, text, text) to authenticated;

-- 묶음 방의 기본 제목 — 앱이 p_title 을 주지 않았을 때만 쓴다.
--   제목들이 공통으로 시작하는 낱말(예: '14:00 딥스')은 한 번만 쓰고 나머지를 ' · ' 로 잇는다.
--   예) '14:00 딥스 · 개인트레이닝 암갈란님 · 자율연습 마랄, 유지운, 박인옥님'
create or replace function public.chat_group_default_title(p_slot_key text)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_titles text[];
  v_toks   text[];
  v_n      int;
  v_prefix text;
  v_out    text;
begin
  if p_slot_key is null then
    return null;
  end if;

  select array_agg(t.title order by t.title) into v_titles
    from public.schedules t
   where public.chat_slot_key(t.class_date, t.start_time, t.location) = p_slot_key;

  if v_titles is null or array_length(v_titles, 1) is null then
    return null;
  end if;
  if array_length(v_titles, 1) = 1 then
    return left(v_titles[1], 80);
  end if;

  v_toks := regexp_split_to_array(btrim(v_titles[1]), '\s+');
  v_n := array_length(v_toks, 1);
  while v_n > 0 loop
    v_prefix := array_to_string(v_toks[1:v_n], ' ');
    if not exists (
      select 1
        from unnest(v_titles) as t(title)
       where left(btrim(t.title), char_length(v_prefix) + 1) <> v_prefix || ' '
    ) then
      exit;
    end if;
    v_n := v_n - 1;
  end loop;

  if v_n <= 0 then
    v_out := array_to_string(v_titles, ' · ');
  else
    v_prefix := array_to_string(v_toks[1:v_n], ' ');
    select v_prefix || ' · ' || string_agg(btrim(substr(btrim(t.title), char_length(v_prefix) + 1)), ' · ' order by t.title)
      into v_out
      from unnest(v_titles) as t(title);
  end if;

  return left(coalesce(v_out, v_titles[1]), 80);
end;
$$;

grant execute on function public.chat_group_default_title(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. chat_rooms.slot_key — 같은 슬롯 방을 하나로 찾기 위한 열쇠
-- ---------------------------------------------------------------------------
alter table public.chat_rooms add column if not exists slot_key text;

-- 기존 세션 방에 slot_key 를 채워 넣는다 (장소가 미정·빈 값이면 null 그대로)
update public.chat_rooms r
   set slot_key = public.chat_slot_key(s.class_date, s.start_time, s.location)
  from public.schedules s
 where r.schedule_id = s.id
   and r.room_type = 'session'
   and r.slot_key is distinct from public.chat_slot_key(s.class_date, s.start_time, s.location);

-- 같은 slot_key 방이 둘 이상이면 메시지가 많은 방(같으면 먼저 만든 방)으로 메시지를 모으고
-- 빈 방을 지운다. 메시지(chat_messages.room_id)는 옮겨질 뿐 지워지지 않는다.
do $$
declare
  g      record;
  v_keep uuid;
begin
  for g in
    select slot_key
      from public.chat_rooms
     where room_type = 'session' and slot_key is not null
     group by slot_key
    having count(*) > 1
  loop
    select r.id into v_keep
      from public.chat_rooms r
     where r.room_type = 'session' and r.slot_key = g.slot_key
     order by (select count(*) from public.chat_messages m where m.room_id = r.id) desc,
              r.created_at asc,
              r.id asc
     limit 1;

    update public.chat_messages m
       set room_id = v_keep
     where m.room_id in (
       select r.id from public.chat_rooms r
        where r.room_type = 'session' and r.slot_key = g.slot_key and r.id <> v_keep
     );

    delete from public.chat_rooms r
     where r.room_type = 'session' and r.slot_key = g.slot_key and r.id <> v_keep;

    update public.chat_rooms r
       set title = coalesce(public.chat_group_default_title(g.slot_key), r.title)
     where r.id = v_keep;
  end loop;
end $$;

-- 한 슬롯에는 세션 방이 하나만
create unique index if not exists chat_rooms_session_slot_key_uidx
  on public.chat_rooms (slot_key)
  where room_type = 'session' and slot_key is not null;

-- ---------------------------------------------------------------------------
-- 3. 수업채팅 초대 (migration-v1.8.13.sql 의 표·정책 — 이미 있으면 그대로)
-- ---------------------------------------------------------------------------
create table if not exists public.chat_room_invites (
  id          uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references public.schedules (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  invited_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  constraint chat_room_invites_schedule_user_key unique (schedule_id, user_id)
);

create index if not exists chat_room_invites_schedule_idx
  on public.chat_room_invites (schedule_id);
create index if not exists chat_room_invites_user_idx
  on public.chat_room_invites (user_id);

alter table public.chat_room_invites enable row level security;

revoke all on public.chat_room_invites from anon, authenticated;
grant select on public.chat_room_invites to authenticated;
grant all on public.chat_room_invites to service_role;

drop policy if exists "chat_room_invites_read_own_or_admin" on public.chat_room_invites;
create policy "chat_room_invites_read_own_or_admin"
  on public.chat_room_invites for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- ---------------------------------------------------------------------------
-- 4. 참여자 판별 — 같은 슬롯 묶음(같은 날짜·시각·정규화 장소)의 어느 일정에라도 참여하면 true
-- ---------------------------------------------------------------------------
create or replace function public.is_schedule_participant(
  p_schedule_id uuid,
  p_user_id     uuid default null
)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  with me as (
    select coalesce(p_user_id, auth.uid()) as uid
  ),
  t as (
    select s.id, s.class_date, s.start_time, s.location,
           public.chat_slot_key(s.class_date, s.start_time, s.location) as slot_key
      from public.schedules s
     where s.id = p_schedule_id
  ),
  grp as (
    select s.id, s.title
      from public.schedules s, t
     where s.id = t.id
        or (
          t.slot_key is not null
          and s.class_date = t.class_date
          and s.start_time = t.start_time
          and public.chat_location_key(s.location) = public.chat_location_key(t.location)
        )
  ),
  mynames as (
    select distinct btrim(n) as name from (
      -- 내 이름: 과정 등록 이름 · 일정 신청 이름 · 이메일 앞부분
      select sc.student_name as n
        from public.student_courses sc, me
       where sc.user_id = me.uid
          or lower(sc.email) = lower(coalesce((select u.email from auth.users u where u.id = me.uid), ''))
      union all
      select r.name as n
        from public.schedule_registrations r, me
       where r.user_id = me.uid
      union all
      select split_part(coalesce((select u.email from auth.users u where u.id = me.uid), ''), '@', 1) as n
        from me
    ) x
    where char_length(btrim(coalesce(n, ''))) >= 2
  )
  select exists (
    select 1
      from me
     where me.uid is not null
       and exists (select 1 from t)
       and (
         -- 1) 묶음 안 어느 일정에라도 직접 신청 (수업신청 완료자)
         exists (
           select 1 from public.schedule_registrations r
            where r.schedule_id in (select id from grp)
              and r.user_id = me.uid
         )
         -- 2) 묶음 안 어느 일정의 제목에라도 내 이름이 포함 (확정 수강생)
         or exists (
           select 1 from grp g, mynames n
            where position(n.name in coalesce(g.title, '')) > 0
         )
         -- 3) 강사가 초대한 회원 (chat_room_invites)
         or exists (
           select 1 from public.chat_room_invites i
            where i.schedule_id in (select id from grp)
              and i.user_id = me.uid
         )
       )
  );
$$;

grant execute on function public.is_schedule_participant(uuid, uuid) to authenticated;

-- 채팅방 읽기 가능 여부 : 전체 방은 로그인 사용자 모두, 세션 방은 강사 또는 참여자
create or replace function public.chat_room_readable(p_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1
      from public.chat_rooms r
     where r.id = p_room_id
       and (
         r.room_type = 'global'
         or public.is_admin()
         or (r.room_type = 'session' and public.is_schedule_participant(r.schedule_id))
       )
  );
$$;

-- 채팅방 쓰기 가능 여부 : 전체 방은 로그인 사용자 모두, 세션 방은 강사 또는 참여자 (v1.8.16 — 기간 제한 없음)
create or replace function public.chat_room_writable(p_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1
      from public.chat_rooms r
     where r.id = p_room_id
       and (
         r.room_type = 'global'
         or (
           r.room_type = 'session'
           and (public.is_admin() or public.is_schedule_participant(r.schedule_id))
         )
       )
  );
$$;

grant execute on function public.chat_room_readable(uuid) to authenticated;
grant execute on function public.chat_room_writable(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. 세션 채팅방 생성 RPC (v1.8.18 — 같은 슬롯이면 한 방)
--    · ensure_session_chat_room(p_schedule_id, p_title default null) → 그 일정이 속한 묶음 방 id
--      - p_title : 앱이 만든 합친 제목(80자 이내). 없으면 기존 제목을 유지하거나 기본 제목을 쓴다.
--      - 같은 slot_key 방이 이미 있으면 새로 만들지 않고 그 방을 돌려준다.
--      - slot_key 가 없는 일정(장소 미정·빈 값)은 예전처럼 그 일정 전용 방 하나(schedule_id 기준).
--    · 예전 1인자 함수(ensure_session_chat_room(uuid))는 지우고 인자 기본값으로 대신한다 —
--      예전 앱(v1.8.17 이하)이 p_schedule_id 만 보내도 그대로 동작한다.
-- ---------------------------------------------------------------------------
drop function if exists public.ensure_session_chat_room(uuid);

create or replace function public.ensure_session_chat_room(
  p_schedule_id uuid,
  p_title       text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid   uuid := auth.uid();
  v_s     public.schedules;
  v_close timestamptz;
  v_time  text;
  v_key   text;
  v_title text;
  v_id    uuid;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;

  select * into v_s from public.schedules where id = p_schedule_id;
  if not found then
    raise exception '일정을 찾지 못했습니다.';
  end if;

  if not (public.is_admin() or public.is_schedule_participant(p_schedule_id)) then
    raise exception '이 세션의 참여자(또는 강사)만 들어갈 수 있습니다.';
  end if;

  v_time := coalesce(v_s.start_time, '')
         || case when coalesce(v_s.end_time, '') <> '' then ' – ' || v_s.end_time else '' end;

  if coalesce(v_s.end_time, '') <> '' then
    v_close := (v_s.class_date + v_s.end_time::time) at time zone 'Asia/Seoul' + interval '30 minutes';
  else
    v_close := (v_s.class_date + v_s.start_time::time) at time zone 'Asia/Seoul' + interval '4 hours';
  end if;

  v_key := public.chat_slot_key(v_s.class_date, v_s.start_time, v_s.location);

  -- 1) 같은 슬롯의 방이 이미 있으면 그 방
  if v_key is not null then
    select id into v_id from public.chat_rooms
     where room_type = 'session' and slot_key = v_key
     limit 1;
  end if;

  -- 2) 이 일정에 붙은 방이 따로 있으면(장소가 바뀌기 전에 만든 방 등) 그것을 쓴다
  if v_id is null then
    select id into v_id from public.chat_rooms where schedule_id = p_schedule_id;
    if v_id is not null and v_key is not null then
      begin
        update public.chat_rooms set slot_key = v_key where id = v_id;
      exception when unique_violation then
        select id into v_id from public.chat_rooms where room_type = 'session' and slot_key = v_key limit 1;
      end;
    end if;
  end if;

  -- 3) 없으면 새로 만든다 (동시에 두 사람이 들어와도 한 방만)
  if v_id is null then
    v_title := coalesce(
      nullif(btrim(coalesce(p_title, '')), ''),
      public.chat_group_default_title(v_key),
      nullif(btrim(v_s.title), ''),
      '세션 단톡'
    );
    v_title := left(v_title, 80);
    begin
      insert into public.chat_rooms (room_type, title, schedule_id, session_date, time_text, location, closes_at, slot_key)
      values ('session', v_title, p_schedule_id, v_s.class_date, v_time, coalesce(v_s.location, ''), v_close, v_key)
      returning id into v_id;
    exception when unique_violation then
      if v_key is not null then
        select id into v_id from public.chat_rooms
         where room_type = 'session' and slot_key = v_key
         limit 1;
      end if;
      if v_id is null then
        select id into v_id from public.chat_rooms where schedule_id = p_schedule_id limit 1;
      end if;
    end;
  end if;

  -- 제목·일시·장소 최신화 — 앱이 합친 제목(p_title)을 주면 그것으로, 아니면 기존 제목 유지
  update public.chat_rooms
     set title        = coalesce(nullif(btrim(coalesce(p_title, '')), ''), title),
         session_date = v_s.class_date,
         time_text    = v_time,
         location     = coalesce(v_s.location, ''),
         closes_at    = v_close,
         slot_key     = coalesce(v_key, slot_key)
   where id = v_id;

  return v_id;
end;
$$;

grant execute on function public.ensure_session_chat_room(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. 강사 전용 — 수업채팅 회원 초대 · 해제 RPC (migration-v1.8.13.sql 에서 옮김)
--    · 일정 하나를 기준으로 초대하지만, 참여자 판별이 묶음(같은 슬롯) 전체를 보므로
--      묶인 채팅방 전체에 초대 효과가 난다.
-- ---------------------------------------------------------------------------
create or replace function public.chat_room_invite_add(
  p_schedule_id uuid,
  p_user_id     uuid
)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if not public.is_admin() then
    raise exception '강사만 수업채팅에 회원을 초대할 수 있습니다.';
  end if;
  if p_schedule_id is null or p_user_id is null then
    raise exception '일정과 회원을 골라 주세요.';
  end if;
  if not exists (select 1 from public.schedules s where s.id = p_schedule_id) then
    raise exception '일정을 찾지 못했습니다.';
  end if;
  if not exists (select 1 from auth.users u where u.id = p_user_id) then
    raise exception '회원을 찾지 못했습니다.';
  end if;

  insert into public.chat_room_invites (schedule_id, user_id, invited_by)
  values (p_schedule_id, p_user_id, auth.uid())
  on conflict (schedule_id, user_id) do nothing;
end;
$$;

create or replace function public.chat_room_invite_remove(
  p_schedule_id uuid,
  p_user_id     uuid
)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if not public.is_admin() then
    raise exception '강사만 수업채팅 초대를 해제할 수 있습니다.';
  end if;
  if p_schedule_id is null or p_user_id is null then
    return;
  end if;

  delete from public.chat_room_invites
   where schedule_id = p_schedule_id
     and user_id = p_user_id;
end;
$$;

grant execute on function public.chat_room_invite_add(uuid, uuid) to authenticated;
grant execute on function public.chat_room_invite_remove(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. PostgREST 스키마 캐시 새로 고침 — 새 열·함수가 앱에 바로 보이도록
-- ---------------------------------------------------------------------------
notify pgrst, 'reload schema';
