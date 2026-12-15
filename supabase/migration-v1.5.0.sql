-- ============================================================================
--  선데이프리다이빙 PWA — v1.5.0 마이그레이션
--  · 교육생 과정성취표 (student_courses)
--  · 수영장 휴무일 / 신청 불가 회차 (pool_closures)
--  · 잠실·딥스테이션 수업 신청 (course_requests)
--  · 강사 알림함 (admin_notifications) + 신청 시 자동 알림 트리거
--  ※ 여러 번 실행해도 안전하도록 작성했습니다.
-- ============================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. 교육생 과정 (student_courses)
--    · 이메일 1개 = 과정 1개. 관리자가 이메일만 먼저 등록해 둘 수 있습니다.
--    · 교육생이 같은 이메일로 가입하면 set_my_course() 가 user_id 를 연결합니다.
-- ---------------------------------------------------------------------------
create table if not exists public.student_courses (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid unique references auth.users (id) on delete set null,
  email        text not null,
  student_name text not null default '',
  level        text not null default 'AIDA2'
                 check (level in ('AIDA2', 'AIDA3', 'AIDA4')),
  theory_done  boolean not null default false,
  theory_at    timestamptz,
  checklist    jsonb not null default '{}'::jsonb,
  notes        text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create unique index if not exists student_courses_email_key
  on public.student_courses (lower(email));
create index if not exists student_courses_name_idx
  on public.student_courses (student_name);

drop trigger if exists student_courses_touch_updated_at on public.student_courses;
create trigger student_courses_touch_updated_at
  before update on public.student_courses
  for each row execute function public.touch_updated_at();

alter table public.student_courses enable row level security;

revoke all on public.student_courses from anon, authenticated;
grant select, insert on public.student_courses to authenticated;
grant all on public.student_courses to service_role;

drop policy if exists "student_courses_select_own_or_admin" on public.student_courses;
create policy "student_courses_select_own_or_admin"
  on public.student_courses for select
  to authenticated
  using (
    public.is_admin()
    or auth.uid() = user_id
    or lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );

-- 교육생은 자기 이메일·계정으로만 최초 과정을 만들 수 있습니다.
drop policy if exists "student_courses_insert_own" on public.student_courses;
create policy "student_courses_insert_own"
  on public.student_courses for insert
  to authenticated
  with check (
    public.is_admin()
    or (
      auth.uid() = user_id
      and lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    )
  );

-- 수정은 관리자만 (교육생은 아래 RPC 로 이름·레벨만 바꿀 수 있습니다).
drop policy if exists "student_courses_update_admin" on public.student_courses;
create policy "student_courses_update_admin"
  on public.student_courses for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "student_courses_delete_admin" on public.student_courses;
create policy "student_courses_delete_admin"
  on public.student_courses for delete
  to authenticated
  using (public.is_admin());

-- 교육생 본인 과정 등록/연결 (이름 · 목표 레벨)
create or replace function public.set_my_course(
  p_name        text,
  p_level       text,
  p_force_level boolean default false
)
returns public.student_courses
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid   uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_name  text := btrim(coalesce(p_name, ''));
  v_row   public.student_courses;
begin
  if v_uid is null or v_email = '' then
    raise exception '로그인이 필요합니다.';
  end if;
  if p_level not in ('AIDA2', 'AIDA3', 'AIDA4') then
    raise exception '과정은 AIDA2 · AIDA3 · AIDA4 중에서 골라 주세요.';
  end if;
  if char_length(v_name) > 30 then
    raise exception '이름은 30자까지 입력할 수 있습니다.';
  end if;

  select * into v_row
    from public.student_courses
   where user_id = v_uid or lower(email) = v_email
   order by (user_id is not null) desc, created_at asc
   limit 1;

  if found then
    update public.student_courses
       set user_id      = coalesce(user_id, v_uid),
           student_name = case when btrim(coalesce(student_name, '')) = '' then v_name else student_name end,
           level        = case
                            when p_force_level then p_level
                            when coalesce(checklist, '{}'::jsonb) = '{}'::jsonb then p_level
                            else level
                          end
     where id = v_row.id
     returning * into v_row;
  else
    insert into public.student_courses (user_id, email, student_name, level)
    values (v_uid, v_email, v_name, p_level)
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

grant execute on function public.set_my_course(text, text, boolean) to authenticated;

-- 관리자: 교육생 추가 / 이름·레벨·메모 수정
create or replace function public.admin_upsert_student_course(
  p_id     uuid,
  p_email  text,
  p_name   text,
  p_level  text,
  p_notes  text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id    uuid;
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if not public.is_admin() then
    raise exception '강사만 교육생 정보를 바꿀 수 있습니다.';
  end if;
  if v_email = '' then
    raise exception '교육생 이메일을 입력해 주세요.';
  end if;
  if p_level not in ('AIDA2', 'AIDA3', 'AIDA4') then
    raise exception '과정은 AIDA2 · AIDA3 · AIDA4 중에서 골라 주세요.';
  end if;

  if p_id is null then
    insert into public.student_courses (email, student_name, level, notes)
    values (v_email, btrim(coalesce(p_name, '')), p_level, coalesce(p_notes, ''))
    on conflict (lower(email)) do update
      set student_name = excluded.student_name,
          level        = excluded.level,
          notes        = excluded.notes
    returning id into v_id;
  else
    update public.student_courses
       set email        = v_email,
           student_name = btrim(coalesce(p_name, '')),
           level        = p_level,
           notes        = coalesce(p_notes, '')
     where id = p_id
    returning id into v_id;
  end if;

  return v_id;
end;
$$;

grant execute on function public.admin_upsert_student_course(uuid, text, text, text, text) to authenticated;

-- 관리자: 이론 완료 · 성취표 저장 (교육생 화면에 그대로 동기화)
create or replace function public.admin_save_student_progress(
  p_id          uuid,
  p_theory_done boolean,
  p_theory_at   timestamptz,
  p_checklist   jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception '강사만 성취표를 저장할 수 있습니다.';
  end if;

  update public.student_courses
     set theory_done = coalesce(p_theory_done, theory_done),
         theory_at   = case when coalesce(p_theory_done, false) then p_theory_at else null end,
         checklist   = coalesce(p_checklist, checklist)
   where id = p_id;
end;
$$;

grant execute on function public.admin_save_student_progress(uuid, boolean, timestamptz, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. 수영장 휴무일 / 신청 불가 회차 (pool_closures)
--    · slot 이 비어 있으면 종일 휴무, 값이 있으면 그 회차만 신청 불가
-- ---------------------------------------------------------------------------
create table if not exists public.pool_closures (
  id          uuid primary key default gen_random_uuid(),
  pool        text not null check (pool in ('잠실', '딥스테이션')),
  closed_date date not null,
  slot        text,
  reason      text not null default '',
  created_at  timestamptz not null default now()
);

create index if not exists pool_closures_date_idx
  on public.pool_closures (pool, closed_date);

alter table public.pool_closures enable row level security;

revoke all on public.pool_closures from anon, authenticated;
grant select on public.pool_closures to anon, authenticated;
grant all on public.pool_closures to service_role;

drop policy if exists "pool_closures_read_all" on public.pool_closures;
create policy "pool_closures_read_all"
  on public.pool_closures for select
  to anon, authenticated
  using (true);

drop policy if exists "pool_closures_insert_admin" on public.pool_closures;
create policy "pool_closures_insert_admin"
  on public.pool_closures for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "pool_closures_delete_admin" on public.pool_closures;
create policy "pool_closures_delete_admin"
  on public.pool_closures for delete
  to authenticated
  using (public.is_admin());

create or replace function public.admin_add_pool_closure(
  p_pool   text,
  p_date   date,
  p_slot   text,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id   uuid;
  v_slot text := nullif(btrim(coalesce(p_slot, '')), '');
begin
  if not public.is_admin() then
    raise exception '강사만 휴무일을 등록할 수 있습니다.';
  end if;
  if p_pool not in ('잠실', '딥스테이션') then
    raise exception '수영장을 확인해 주세요.';
  end if;

  select id into v_id
    from public.pool_closures
   where pool = p_pool
     and closed_date = p_date
     and coalesce(slot, '') = coalesce(v_slot, '')
   limit 1;

  if found then
    update public.pool_closures
       set reason = coalesce(p_reason, '')
     where id = v_id;
  else
    insert into public.pool_closures (pool, closed_date, slot, reason)
    values (p_pool, p_date, v_slot, coalesce(p_reason, ''))
    returning id into v_id;
  end if;

  return v_id;
end;
$$;

create or replace function public.admin_delete_pool_closure(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception '강사만 휴무일을 해제할 수 있습니다.';
  end if;
  delete from public.pool_closures where id = p_id;
end;
$$;

grant execute on function public.admin_add_pool_closure(text, date, text, text) to authenticated;
grant execute on function public.admin_delete_pool_closure(uuid) to authenticated;

-- 초기 시드 ─ 잠실 KUA 다이빙풀장 정기휴관: 매월 셋째 주 월요일
insert into public.pool_closures (pool, closed_date, slot, reason)
select '잠실', d::date, null, '매월 셋째 주 월요일 정기휴관'
  from (values ('2026-12-21'), ('2027-01-18'), ('2027-02-15'), ('2027-03-15')) as v(d)
 where not exists (
   select 1 from public.pool_closures c
    where c.pool = '잠실' and c.closed_date = v.d::date and c.slot is null
 );

-- ---------------------------------------------------------------------------
-- 3. 수업 신청 (course_requests)
-- ---------------------------------------------------------------------------
create table if not exists public.course_requests (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references auth.users (id) on delete cascade,
  email                text not null,
  student_name         text not null,
  level                text not null,
  pool                 text not null check (pool in ('이론', '잠실', '딥스테이션')),
  req_date             date not null,
  req_slot             text not null,
  status               text not null default 'pending'
                         check (status in ('pending', 'confirmed', 'rejected')),
  fee_text             text not null default '',
  agreed_refund_policy boolean not null default true,
  confirmed_at         timestamptz,
  created_at           timestamptz not null default now()
);

create index if not exists course_requests_user_idx
  on public.course_requests (user_id, req_date);
create index if not exists course_requests_date_idx
  on public.course_requests (req_date, pool);

alter table public.course_requests enable row level security;

revoke all on public.course_requests from anon, authenticated;
grant select, insert on public.course_requests to authenticated;
grant all on public.course_requests to service_role;

drop policy if exists "course_requests_select_own_or_admin" on public.course_requests;
create policy "course_requests_select_own_or_admin"
  on public.course_requests for select
  to authenticated
  using (public.is_admin() or auth.uid() = user_id);

drop policy if exists "course_requests_insert_own" on public.course_requests;
create policy "course_requests_insert_own"
  on public.course_requests for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "course_requests_update_admin" on public.course_requests;
create policy "course_requests_update_admin"
  on public.course_requests for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 교육생: 신청 접수 (본인 과정·이름·이메일은 서버에서 채웁니다)
create or replace function public.submit_course_request(
  p_pool     text,
  p_date     date,
  p_slot     text,
  p_fee_text text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid    uuid := auth.uid();
  v_email  text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_course public.student_courses;
  v_id     uuid;
  v_slot   text := btrim(coalesce(p_slot, ''));
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;
  if p_pool not in ('이론', '잠실', '딥스테이션') then
    raise exception '신청할 수업을 확인해 주세요.';
  end if;
  if p_date is null or p_date < current_date then
    raise exception '지난 날짜에는 신청할 수 없습니다.';
  end if;
  if v_slot = '' then
    raise exception '회차를 골라 주세요.';
  end if;

  select * into v_course
    from public.student_courses
   where user_id = v_uid or lower(email) = v_email
   order by (user_id is not null) desc
   limit 1;

  if not found then
    raise exception '먼저 내 과정(이름 · AIDA 레벨)을 등록해 주세요.';
  end if;

  if exists (
    select 1 from public.pool_closures c
     where c.pool = p_pool
       and c.closed_date = p_date
       and (c.slot is null or c.slot = v_slot)
  ) then
    raise exception '해당 날짜·회차는 신청할 수 없습니다.';
  end if;

  if exists (
    select 1 from public.course_requests r
     where r.user_id = v_uid
       and r.pool = p_pool
       and r.req_date = p_date
       and r.req_slot = v_slot
       and r.status <> 'rejected'
  ) then
    raise exception '같은 날짜·회차로 이미 신청한 내역이 있습니다.';
  end if;

  insert into public.course_requests (
    user_id, email, student_name, level, pool, req_date, req_slot, fee_text, agreed_refund_policy
  ) values (
    v_uid, v_email, coalesce(nullif(btrim(v_course.student_name), ''), split_part(v_email, '@', 1)),
    v_course.level, p_pool, p_date, v_slot, coalesce(p_fee_text, ''), true
  )
  returning id into v_id;

  return v_id;
end;
$$;

grant execute on function public.submit_course_request(text, date, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. 강사 알림함 (admin_notifications)
--    · 확인(is_read)만 해서는 목록에서 사라지지 않습니다.
--    · 강사가 삭제(is_deleted = true)해야만 목록에서 빠집니다.
-- ---------------------------------------------------------------------------
create table if not exists public.admin_notifications (
  id         uuid primary key default gen_random_uuid(),
  request_id uuid references public.course_requests (id) on delete cascade,
  title      text not null,
  body       text not null,
  is_read    boolean not null default false,
  is_deleted boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists admin_notifications_alive_idx
  on public.admin_notifications (is_deleted, created_at desc);

alter table public.admin_notifications enable row level security;

revoke all on public.admin_notifications from anon, authenticated;
grant select, update, delete on public.admin_notifications to authenticated;
grant all on public.admin_notifications to service_role;

drop policy if exists "admin_notifications_admin_all" on public.admin_notifications;
create policy "admin_notifications_admin_all"
  on public.admin_notifications for select
  to authenticated
  using (public.is_admin());

drop policy if exists "admin_notifications_admin_update" on public.admin_notifications;
create policy "admin_notifications_admin_update"
  on public.admin_notifications for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "admin_notifications_admin_delete" on public.admin_notifications;
create policy "admin_notifications_admin_delete"
  on public.admin_notifications for delete
  to authenticated
  using (public.is_admin());

-- 신청이 들어오면 강사 알림을 자동으로 만듭니다 (security definer 트리거)
create or replace function public.notify_admin_on_course_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_week   text := '';
  v_title  text;
  v_body   text;
begin
  begin
    v_week := (array['일', '월', '화', '수', '목', '금', '토'])[extract(dow from new.req_date)::int + 1];
  exception when others then
    v_week := '';
  end;

  v_title := '수업 신청 · ' || new.pool || ' ' ||
             to_char(new.req_date, 'MM/DD') ||
             case when v_week <> '' then '(' || v_week || ')' else '' end ||
             ' ' || new.req_slot;

  v_body := coalesce(nullif(btrim(new.student_name), ''), new.email) ||
            ' · ' || new.level ||
            ' · ' || new.pool || ' ' || to_char(new.req_date, 'YYYY-MM-DD') ||
            ' (' || v_week || ') ' || new.req_slot ||
            case when coalesce(new.fee_text, '') <> '' then ' · ' || new.fee_text else '' end ||
            ' · ' || new.email;

  insert into public.admin_notifications (request_id, title, body)
  values (new.id, v_title, v_body);

  return new;
end;
$$;

drop trigger if exists course_requests_notify_admin on public.course_requests;
create trigger course_requests_notify_admin
  after insert on public.course_requests
  for each row execute function public.notify_admin_on_course_request();

-- 강사: 알림 읽음 처리 (목록에서 사라지지 않음)
create or replace function public.admin_mark_notification_read(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception '강사만 알림을 확인할 수 있습니다.';
  end if;
  update public.admin_notifications set is_read = true where id = p_id;
end;
$$;

-- 강사: 알림 삭제 (직접 지우기 전에는 계속 남습니다)
create or replace function public.admin_delete_notification(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception '강사만 알림을 삭제할 수 있습니다.';
  end if;
  update public.admin_notifications set is_deleted = true, is_read = true where id = p_id;
end;
$$;

-- 강사: 신청 확정 / 반려
create or replace function public.admin_set_request_status(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception '강사만 신청을 확정할 수 있습니다.';
  end if;
  if p_status not in ('pending', 'confirmed', 'rejected') then
    raise exception '상태를 확인해 주세요.';
  end if;

  update public.course_requests
     set status       = p_status,
         confirmed_at = case when p_status = 'confirmed' then coalesce(confirmed_at, now()) else null end
   where id = p_id;

  update public.admin_notifications
     set is_read = true
   where request_id = p_id;
end;
$$;

grant execute on function public.admin_mark_notification_read(uuid) to authenticated;
grant execute on function public.admin_delete_notification(uuid) to authenticated;
grant execute on function public.admin_set_request_status(uuid, text) to authenticated;
