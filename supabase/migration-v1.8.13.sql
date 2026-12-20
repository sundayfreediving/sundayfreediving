-- ============================================================================
--  선데이프리다이빙 PWA — v1.8.13 마이그레이션
--  수업채팅 입장 권한 개편 — "강사가 초대한 사람과 기존에 수업신청이 완료된 사람만"
--
--  · 바뀌는 것
--     1) 같은 날짜·시간·장소의 다른 일정 참여자를 자동으로 끌어오던 규칙 제거
--     2) 강사(관리자)가 수업채팅 회원을 초대·해제할 수 있는 chat_room_invites 표와 RPC 2종 추가
--     3) is_schedule_participant() —
--          그 일정에 ① schedule_registrations 신청자 ② 일정 제목에 이름이 있는 확정 수강생
--          ③ chat_room_invites 초대받은 회원 — 셋 중 하나일 때만 true
--     4) 지난 수업(closes_at <= now()) 열람 정책 —
--          강사 + 신청 완료자 + 강사가 초대한 사람은 그대로 읽을 수 있다(읽기 전용).
--          쓰기만 chat_room_writable()이 막는다. (2026-12-20 사용자 결정)
--  ※ 여러 번 실행해도 안전하도록 작성했습니다.
--  ※ 적용: Supabase 대시보드 SQL Editor 에 그대로 붙여 실행하거나
--          `supabase db push` / Management API 로 이 파일을 실행합니다.
-- ============================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. 수업채팅 초대 (chat_room_invites)
--    · 수업 일정(schedules) 1개 × 회원(auth.users) 1명당 한 행
--    · 이 표에 행이 있는 회원은 그 일정의 수업채팅을 읽을 수 있고(끝난 뒤엔 읽기 전용),
--      쓰기는 closes_at 전까지만 할 수 있다.
--    · 초대/해제는 강사만 — 아래 chat_room_invite_add / chat_room_invite_remove RPC 로만 합니다.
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

-- 읽기: 본인 초대 행 또는 강사 전부. (초대·해제 쓰기는 RPC 만)
drop policy if exists "chat_room_invites_read_own_or_admin" on public.chat_room_invites;
create policy "chat_room_invites_read_own_or_admin"
  on public.chat_room_invites for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- ---------------------------------------------------------------------------
-- 2. 참여자 판별 헬퍼 교체 (v1.8.9 함수를 대체)
--    세션 방 참여자 =
--      · 그 일정에 직접 신청한 회원 (schedule_registrations.user_id = 나)
--      · 일정 제목에 내 이름(student_courses.student_name 등)이 들어 있는 확정 수강생
--      · 강사가 초대한 회원 (chat_room_invites)
--    ※ v1.8.9 의 '같은 날짜·시간·장소의 다른 일정 참여자' 조건은 제거했습니다.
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
       and exists (select 1 from public.schedules t where t.id = p_schedule_id)
       and (
         -- 1) 그 일정에 직접 신청 (기존 수업신청 완료자)
         exists (
           select 1 from public.schedule_registrations r
            where r.schedule_id = p_schedule_id and r.user_id = me.uid
         )
         -- 2) 일정 제목에 내 이름이 포함 (확정 수강생)
         or exists (
           select 1
             from public.schedules t, mynames n
            where t.id = p_schedule_id
              and position(n.name in coalesce(t.title, '')) > 0
         )
         -- 3) 강사가 초대한 회원 (v1.8.13)
         or exists (
           select 1 from public.chat_room_invites i
            where i.schedule_id = p_schedule_id and i.user_id = me.uid
         )
       )
  );
$$;

-- 채팅방 읽기 가능 여부 : 전체 방은 로그인 사용자 모두, 세션 방은 강사 또는 참여자(신청·제목 이름·초대)
--   · 수업이 끝난(closes_at <= now()) 뒤에도 이 함수는 그대로 true 다 — 참여자·초대받은 사람·강사는
--     지난 수업 채팅을 읽기 전용으로 볼 수 있다. 쓰기 차단은 아래 chat_room_writable 이 맡는다.
--   · 지난 수업 열람 정책을 바꿀 때도 이 함수 한 곳만 고치면 된다.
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

grant execute on function public.is_schedule_participant(uuid, uuid) to authenticated;
grant execute on function public.chat_room_readable(uuid) to authenticated;
grant execute on function public.chat_room_writable(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. 세션 채팅방 생성 RPC (v1.8.9 와 같은 규칙 — is_schedule_participant 만 새 규칙으로 바뀜)
--    · ensure_session_chat_room(p_schedule_id) → 그 일정의 세션 방 id
--      (없으면 만들고, 있으면 일정 제목·시간·장소·종료 시각을 최신으로 맞춘다)
--    · 세션 종료 시각(closes_at):
--        end_time 이 있으면  end_time + 30분
--        없으면              start_time + 4시간   (기준은 한국 시간 Asia/Seoul)
-- ---------------------------------------------------------------------------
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

grant execute on function public.ensure_session_chat_room(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. 강사 전용 — 수업채팅 회원 초대 · 해제 RPC (v1.8.13)
--    앱: 수업채팅방 상단 '👥 초대' 버튼 → 회원 고르기 → chat_room_invite_add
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
-- 5. PostgREST 스키마 캐시 새로 고침 — 새 표·함수가 앱에 바로 보이도록
-- ---------------------------------------------------------------------------
notify pgrst, 'reload schema';
