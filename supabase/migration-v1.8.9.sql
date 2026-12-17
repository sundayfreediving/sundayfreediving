-- ============================================================================
--  선데이프리다이빙 PWA — v1.8.9 마이그레이션
--  · 교육생 전체 단톡방 (chat_rooms.room_type = 'global') 1개
--  · 세션(수업·정트·자율연습)별 임시 단톡방 (chat_rooms.room_type = 'session')
--    — 일정 카드에서 들어올 때 ensure_session_chat_room(schedule_id) 이 자동으로 만든다.
--  · 실시간 수신을 위해 chat_messages 를 supabase_realtime publication 에 추가.
--  ※ 여러 번 실행해도 안전하도록 작성했습니다.
-- ============================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. 채팅방 (chat_rooms)
--    · room_type : 'global'(전체 단톡방) | 'session'(세션 임시 단톡방)
--    · schedule_id : 세션 방이면 일정(schedules.id) 1개와 1:1 (unique)
--    · closes_at : 세션 종료 시각. 이 시각이 지나면 읽기만 가능(입력 차단)
-- ---------------------------------------------------------------------------
create table if not exists public.chat_rooms (
  id           uuid primary key default gen_random_uuid(),
  room_type    text not null check (room_type in ('global', 'session')),
  title        text not null check (char_length(btrim(title)) between 1 and 80),
  schedule_id  uuid unique references public.schedules (id) on delete cascade,
  session_date date,
  time_text    text not null default '' check (char_length(time_text) <= 60),
  location     text not null default '' check (char_length(location) <= 40),
  closes_at    timestamptz,
  created_at   timestamptz not null default now(),
  constraint chat_rooms_session_needs_schedule
    check ((room_type = 'session' and schedule_id is not null)
        or (room_type = 'global' and schedule_id is null))
);

-- 전체 단톡방은 딱 1개만 존재하도록 (부분 유니크 인덱스)
create unique index if not exists chat_rooms_single_global_idx
  on public.chat_rooms (room_type)
  where room_type = 'global';

create index if not exists chat_rooms_session_date_idx
  on public.chat_rooms (session_date);

-- 기본 전체 단톡방 1개 seed
insert into public.chat_rooms (room_type, title)
select 'global', '선데이프리다이빙 전체 단톡방'
 where not exists (select 1 from public.chat_rooms where room_type = 'global');

-- ---------------------------------------------------------------------------
-- 2. 채팅 메시지 (chat_messages)
-- ---------------------------------------------------------------------------
create table if not exists public.chat_messages (
  id          bigint generated always as identity primary key,
  room_id     uuid not null references public.chat_rooms (id) on delete cascade,
  user_id     uuid references auth.users (id) on delete set null,
  sender_name text not null default '' check (char_length(sender_name) <= 24),
  is_admin    boolean not null default false,
  body        text not null check (char_length(btrim(body)) between 1 and 500),
  created_at  timestamptz not null default now()
);

create index if not exists chat_messages_room_idx
  on public.chat_messages (room_id, created_at);

-- ---------------------------------------------------------------------------
-- 3. 참여자 판별 헬퍼 (SECURITY DEFINER — RLS 안에서 안전하게 조회)
--    세션 방 참여자 =
--      · 일정 신청자 (schedule_registrations.user_id = 나)
--      · 일정 제목에 내 이름(student_courses.student_name 등)이 들어 있는 회원
--      · 같은 날짜·시간·장소의 다른 일정에 참여(신청 or 제목에 이름) 중인 회원
-- ---------------------------------------------------------------------------
create or replace function public.chat_display_name(p_user_id uuid default null)
returns text
language sql
stable
security definer
set search_path = public, auth
as $$
  with me as (select coalesce(p_user_id, auth.uid()) as uid)
  select coalesce(
    (select nullif(btrim(sc.student_name), '')
       from public.student_courses sc, me
      where sc.user_id = me.uid
         or lower(sc.email) = lower(coalesce((select u.email from auth.users u where u.id = me.uid), ''))
      order by (sc.user_id is not null) desc
      limit 1),
    (select nullif(btrim(r.name), '')
       from public.schedule_registrations r, me
      where r.user_id = me.uid
      order by r.created_at desc
      limit 1),
    nullif(split_part(coalesce((select u.email from auth.users u where u.id = (select uid from me)), ''), '@', 1), '')
  );
$$;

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
  ),
  target as (
    select * from public.schedules where id = p_schedule_id
  )
  select exists (
    select 1
      from me, target t
     where me.uid is not null
       and (
         -- 1) 그 일정에 직접 신청
         exists (
           select 1 from public.schedule_registrations r
            where r.schedule_id = t.id and r.user_id = me.uid
         )
         -- 2) 일정 제목에 내 이름이 포함
         or exists (
           select 1 from mynames n
            where position(n.name in coalesce(t.title, '')) > 0
         )
         -- 3) 같은 날짜·시간·장소의 다른 세션에 참여 중
         or exists (
           select 1
             from public.schedules s2
            where s2.id <> t.id
              and s2.class_date = t.class_date
              and s2.start_time = t.start_time
              and s2.location = t.location
              and (
                exists (
                  select 1 from public.schedule_registrations r2
                   where r2.schedule_id = s2.id and r2.user_id = me.uid
                )
                or exists (
                  select 1 from mynames n2
                   where position(n2.name in coalesce(s2.title, '')) > 0
                )
              )
         )
       )
  );
$$;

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

-- 채팅방 쓰기 가능 여부 : 전체 방은 로그인 사용자 모두,
--   세션 방은 종료 시각(closes_at) 전까지만 (지나면 읽기 전용)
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
           and coalesce(r.closes_at, '-infinity'::timestamptz) > now()
           and (public.is_admin() or public.is_schedule_participant(r.schedule_id))
         )
       )
  );
$$;

grant execute on function public.chat_display_name(uuid) to authenticated;
grant execute on function public.is_schedule_participant(uuid, uuid) to authenticated;
grant execute on function public.chat_room_readable(uuid) to authenticated;
grant execute on function public.chat_room_writable(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. 전체 단톡방 · 세션 단톡방 자동 생성 RPC
--    · ensure_global_chat_room()             → 전체 단톡방 id
--    · ensure_session_chat_room(p_schedule_id) → 그 일정의 세션 방 id
--      (없으면 만들고, 있으면 일정 제목·시간·장소·종료 시각을 최신으로 맞춘다)
--    · 세션 종료 시각(closes_at):
--        end_time 이 있으면  end_time + 30분
--        없으면              start_time + 4시간   (기준은 한국 시간 Asia/Seoul)
-- ---------------------------------------------------------------------------
create or replace function public.ensure_global_chat_room()
returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다.';
  end if;

  select id into v_id from public.chat_rooms where room_type = 'global' limit 1;
  if v_id is not null then
    return v_id;
  end if;

  insert into public.chat_rooms (room_type, title)
  values ('global', '선데이프리다이빙 전체 단톡방')
  on conflict (room_type) where room_type = 'global' do nothing;

  select id into v_id from public.chat_rooms where room_type = 'global' limit 1;
  return v_id;
end;
$$;

create or replace function public.ensure_session_chat_room(p_schedule_id uuid)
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

  insert into public.chat_rooms (room_type, title, schedule_id, session_date, time_text, location, closes_at)
  values (
    'session',
    coalesce(nullif(btrim(v_s.title), ''), '세션 단톡'),
    p_schedule_id,
    v_s.class_date,
    v_time,
    coalesce(v_s.location, ''),
    v_close
  )
  on conflict (schedule_id) do update
     set title        = excluded.title,
         session_date = excluded.session_date,
         time_text    = excluded.time_text,
         location     = excluded.location,
         closes_at    = excluded.closes_at;

  select id into v_id from public.chat_rooms where schedule_id = p_schedule_id;
  return v_id;
end;
$$;

grant execute on function public.ensure_global_chat_room() to authenticated;
grant execute on function public.ensure_session_chat_room(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. 메시지 입력 전 정리 트리거
--    · body 앞뒤 공백 제거, sender_name 비었으면 서버에서 이름을 채움
--    · is_admin 은 클라이언트 값 대신 서버에서 판정(강사 계정 여부)
-- ---------------------------------------------------------------------------
create or replace function public.chat_messages_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  new.body := btrim(coalesce(new.body, ''));
  new.sender_name := left(btrim(coalesce(new.sender_name, '')), 24);
  if new.sender_name = '' then
    new.sender_name := left(coalesce(public.chat_display_name(new.user_id), '익명'), 24);
  end if;
  new.is_admin := coalesce(public.is_admin(), false);
  new.created_at := now();
  return new;
end;
$$;

drop trigger if exists chat_messages_before_insert on public.chat_messages;
create trigger chat_messages_before_insert
  before insert on public.chat_messages
  for each row execute function public.chat_messages_before_insert();

-- ---------------------------------------------------------------------------
-- 6. RLS · 권한
-- ---------------------------------------------------------------------------
alter table public.chat_rooms enable row level security;
alter table public.chat_messages enable row level security;

revoke all on public.chat_rooms from anon, authenticated;
grant select on public.chat_rooms to authenticated;
grant all on public.chat_rooms to service_role;

revoke all on public.chat_messages from anon, authenticated;
grant select, insert on public.chat_messages to authenticated;
grant all on public.chat_messages to service_role;
grant usage, select on sequence public.chat_messages_id_seq to authenticated;

drop policy if exists "chat_rooms_read" on public.chat_rooms;
create policy "chat_rooms_read"
  on public.chat_rooms for select
  to authenticated
  using (public.chat_room_readable(id));

drop policy if exists "chat_messages_read" on public.chat_messages;
create policy "chat_messages_read"
  on public.chat_messages for select
  to authenticated
  using (public.chat_room_readable(room_id));

-- 쓰기: 본인 명의(user_id = auth.uid()) 이고, 방이 쓰기 가능(세션은 closes_at 전)일 때만
drop policy if exists "chat_messages_insert" on public.chat_messages;
create policy "chat_messages_insert"
  on public.chat_messages for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and public.chat_room_writable(room_id)
  );

-- 삭제: 강사만 (테스트 메시지 정리 등)
drop policy if exists "chat_messages_admin_delete" on public.chat_messages;
create policy "chat_messages_admin_delete"
  on public.chat_messages for delete
  to authenticated
  using (public.is_admin());

-- ---------------------------------------------------------------------------
-- 7. Realtime — chat_messages 를 supabase_realtime publication 에 추가
-- ---------------------------------------------------------------------------
alter table public.chat_messages replica identity full;

do $$
begin
  alter publication supabase_realtime add table public.chat_messages;
exception
  when duplicate_object then null;
end $$;
