-- ============================================================================
--  선데이프리다이빙 PWA — Supabase 스키마 (v1.5.0)
--  Supabase Dashboard → SQL Editor → New query → 아래 전체를 붙여넣고 RUN
--  ※ 여러 번 실행해도 안전하도록 작성했습니다.
-- ============================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 0. 앱 설정값 (외부 읽기 차단) + 관리자 판별
--    v1.4.4: 관리자 번호(PIN) 폐지 → 강사 계정 로그인 세션 기준
--    v1.8.5: 이메일 평문 대신 SHA-256 해시로 비교 (저장소에 개인 이메일을 남기지 않음)
-- ---------------------------------------------------------------------------
create table if not exists public.app_settings (
  key   text primary key,
  value text not null
);

alter table public.app_settings enable row level security;

-- v1.4.4: 예전 PIN 값과 PIN 확인 함수를 정리합니다.
update public.app_settings set value = '' where key = 'admin_pin';
delete from public.app_settings where key = 'admin_pin';
drop function if exists public.verify_admin_pin(text);

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1 from auth.users u
     where u.id = auth.uid()
       and encode(sha256(convert_to(lower(u.email), 'UTF8')), 'hex') = '938197327883a9ba32df01e3897fbcf5f02ee32b95f2ff8cacc042ae6d23aae0'
  )
  or encode(sha256(convert_to(lower(coalesce(auth.jwt() ->> 'email', '')), 'UTF8')), 'hex')
     = '938197327883a9ba32df01e3897fbcf5f02ee32b95f2ff8cacc042ae6d23aae0';
$$;

grant execute on function public.is_admin() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. 수업일정 (누구나 열람, 관리자 번호 입력 시에만 추가/수정/삭제)
-- ---------------------------------------------------------------------------
create table if not exists public.schedules (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (char_length(btrim(title)) between 1 and 80),
  class_date  date not null,
  start_time  text not null default '19:00'
                check (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  end_time    text
                check (end_time is null or end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  location    text not null default 'K26'
                check (char_length(location) between 1 and 40),
  level       text not null default 'AIDA2'
                check (char_length(level) between 1 and 20),
  capacity    integer check (capacity is null or (capacity >= 0 and capacity <= 99)),
  notes       text check (notes is null or char_length(notes) <= 500),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists schedules_date_idx on public.schedules (class_date, start_time);

alter table public.schedules enable row level security;

drop policy if exists "schedules_read_all" on public.schedules;
create policy "schedules_read_all"
  on public.schedules for select
  to anon, authenticated
  using (true);

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists schedules_touch_updated_at on public.schedules;
create trigger schedules_touch_updated_at
  before update on public.schedules
  for each row execute function public.touch_updated_at();

create or replace function public.admin_upsert_schedule(
  p_id         uuid,
  p_title      text,
  p_class_date date,
  p_start_time text,
  p_end_time   text,
  p_location   text,
  p_level      text,
  p_capacity   integer,
  p_notes      text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception '관리자만 일정을 바꿀 수 있습니다.';
  end if;

  if p_id is null then
    insert into public.schedules (title, class_date, start_time, end_time, location, level, capacity, notes)
    values (p_title, p_class_date, p_start_time, p_end_time, p_location, p_level, p_capacity, p_notes)
    returning id into v_id;
  else
    update public.schedules
       set title      = p_title,
           class_date = p_class_date,
           start_time = p_start_time,
           end_time   = p_end_time,
           location   = p_location,
           level      = p_level,
           capacity   = p_capacity,
           notes      = p_notes
     where id = p_id
    returning id into v_id;
  end if;
  return v_id;
end;
$$;

-- 예전 PIN 기반 서명은 남기지 않습니다.
drop function if exists public.admin_upsert_schedule(text, uuid, text, date, text, text, text, text, integer, text);
drop function if exists public.admin_delete_schedule(text, uuid);

grant execute on function public.admin_upsert_schedule(uuid, text, date, text, text, text, text, integer, text) to authenticated;

create or replace function public.upsert_schedule(
  p_id         uuid,
  p_title      text,
  p_class_date date,
  p_start_time text,
  p_end_time   text,
  p_location   text,
  p_level      text,
  p_capacity   integer,
  p_notes      text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception '관리자만 일정을 바꿀 수 있습니다.';
  end if;

  if p_id is null then
    insert into public.schedules (title, class_date, start_time, end_time, location, level, capacity, notes)
    values (p_title, p_class_date, p_start_time, p_end_time, p_location, p_level, p_capacity, p_notes)
    returning id into v_id;
  else
    update public.schedules
       set title      = p_title,
           class_date = p_class_date,
           start_time = p_start_time,
           end_time   = p_end_time,
           location   = p_location,
           level      = p_level,
           capacity   = p_capacity,
           notes      = p_notes
     where id = p_id
    returning id into v_id;
  end if;
  return v_id;
end;
$$;

create or replace function public.delete_schedule(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception '관리자만 일정을 삭제할 수 있습니다.';
  end if;
  delete from public.schedules where id = p_id;
end;
$$;

grant execute on function public.upsert_schedule(uuid, text, date, text, text, text, text, integer, text) to authenticated;
grant execute on function public.delete_schedule(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 1-B. 일정 신청 (v1.4.4)
--      · 읽기: 누구나 (달력에 신청자 이름 표시)
--      · 쓰기: SECURITY DEFINER RPC 로만
-- ---------------------------------------------------------------------------
create table if not exists public.schedule_registrations (
  id          uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references public.schedules (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 20),
  created_at  timestamptz not null default now(),
  unique (schedule_id, user_id)
);

create index if not exists schedule_registrations_schedule_idx
  on public.schedule_registrations (schedule_id, created_at);

alter table public.schedule_registrations enable row level security;

revoke all on public.schedule_registrations from anon, authenticated;
grant select on public.schedule_registrations to anon, authenticated;
grant all on public.schedule_registrations to service_role;

drop policy if exists "registrations_read_all" on public.schedule_registrations;
create policy "registrations_read_all"
  on public.schedule_registrations for select
  to anon, authenticated
  using (true);

create or replace function public.register_schedule(p_schedule_id uuid, p_name text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid   uuid := auth.uid();
  v_name  text := btrim(coalesce(p_name, ''));
  v_cap   integer;
  v_count integer;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;
  if char_length(v_name) < 1 then
    raise exception '신청자 이름을 입력해 주세요.';
  end if;
  if char_length(v_name) > 20 then
    raise exception '이름은 20자까지 입력할 수 있습니다.';
  end if;

  -- 정원 확인 중 동시 신청으로 정원을 넘지 않도록 일정 행을 잠급니다.
  select capacity into v_cap
    from public.schedules
   where id = p_schedule_id
     for update;

  if not found then
    raise exception '일정을 찾지 못했습니다.';
  end if;

  if v_cap is not null
     and not exists (
       select 1 from public.schedule_registrations
        where schedule_id = p_schedule_id and user_id = v_uid
     ) then
    select count(*) into v_count
      from public.schedule_registrations
     where schedule_id = p_schedule_id;
    if v_count >= v_cap then
      raise exception '정원이 마감되었습니다.';
    end if;
  end if;

  insert into public.schedule_registrations (schedule_id, user_id, name)
  values (p_schedule_id, v_uid, v_name)
  on conflict (schedule_id, user_id) do update set name = excluded.name;
end;
$$;

create or replace function public.cancel_schedule_registration(
  p_schedule_id uuid,
  p_user_id     uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid    uuid := auth.uid();
  v_target uuid := coalesce(p_user_id, v_uid);
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;
  if v_target <> v_uid and not public.is_admin() then
    raise exception '본인 신청만 취소할 수 있습니다.';
  end if;

  delete from public.schedule_registrations
   where schedule_id = p_schedule_id
     and user_id = v_target;

  if not found then
    raise exception '신청 내역이 없습니다.';
  end if;
end;
$$;

grant execute on function public.register_schedule(uuid, text) to authenticated;
grant execute on function public.cancel_schedule_registration(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. 버디 모집 글 (누구나 읽기/쓰기, 본인만 수정, 관리자만 삭제)
-- ---------------------------------------------------------------------------
create table if not exists public.buddy_posts (
  id           uuid primary key default gen_random_uuid(),
  nickname     text not null default '익명'
                 check (char_length(btrim(nickname)) between 1 and 20),
  content      text not null
                 check (char_length(btrim(content)) between 1 and 200),
  tag_date     date,
  tag_pool     text check (tag_pool is null or char_length(btrim(tag_pool)) between 1 and 30),
  author_token text,
  created_at   timestamptz not null default now()
);

alter table public.buddy_posts add column if not exists author_token text;
alter table public.buddy_posts add column if not exists avatar_url text;
alter table public.buddy_posts drop constraint if exists buddy_posts_tag_pool_check;
alter table public.buddy_posts add constraint buddy_posts_tag_pool_check
  check (tag_pool is null or char_length(btrim(tag_pool)) between 1 and 30);

create index if not exists buddy_posts_created_idx on public.buddy_posts (created_at desc);

alter table public.buddy_posts enable row level security;

drop policy if exists "posts_read_all"   on public.buddy_posts;
drop policy if exists "posts_insert_all" on public.buddy_posts;

create policy "posts_read_all"
  on public.buddy_posts for select
  to anon, authenticated
  using (true);

create policy "posts_insert_all"
  on public.buddy_posts for insert
  to anon, authenticated
  with check (
    char_length(btrim(content)) between 1 and 200
    and char_length(btrim(nickname)) between 1 and 20
    and (tag_pool is null or char_length(btrim(tag_pool)) between 1 and 30)
  );

create or replace function public.update_buddy_post(
  p_id       uuid,
  p_token    text,
  p_content  text,
  p_tag_date date,
  p_tag_pool text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.buddy_posts
     set content  = p_content,
         tag_date = p_tag_date,
         tag_pool = p_tag_pool
   where id = p_id
     and author_token is not null
     and author_token = p_token;

  if not found then
    raise exception '본인이 작성한 글만 수정할 수 있습니다.';
  end if;
end;
$$;

create or replace function public.admin_update_buddy_post(
  p_id       uuid,
  p_content  text,
  p_tag_date date,
  p_tag_pool text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception '관리자만 수정할 수 있습니다.';
  end if;

  update public.buddy_posts
     set content  = p_content,
         tag_date = p_tag_date,
         tag_pool = p_tag_pool
   where id = p_id;
end;
$$;

create or replace function public.admin_delete_buddy_post(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception '관리자만 삭제할 수 있습니다.';
  end if;
  delete from public.buddy_posts where id = p_id;
end;
$$;

-- 예전 PIN 기반 서명은 남기지 않습니다.
drop function if exists public.admin_update_buddy_post(text, uuid, text, date, text);
drop function if exists public.admin_delete_buddy_post(text, uuid);

grant execute on function public.admin_update_buddy_post(uuid, text, date, text) to authenticated;
grant execute on function public.admin_delete_buddy_post(uuid) to authenticated;

create or replace function public.delete_buddy_post(p_id uuid, p_token text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.buddy_posts
   where id = p_id
     and author_token is not null
     and author_token = p_token;

  if not found then
    raise exception '본인이 작성한 글만 삭제할 수 있습니다.';
  end if;
end;
$$;

grant execute on function public.delete_buddy_post(uuid, text) to anon, authenticated;

create or replace function public.sync_my_avatar(p_token text, p_avatar_url text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_token is null or char_length(btrim(p_token)) = 0 then
    return;
  end if;
  update public.buddy_posts
     set avatar_url = nullif(p_avatar_url, '')
   where author_token = p_token;
end;
$$;

create or replace function public.admin_sync_brand_avatar(p_avatar_url text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception '관리자만 동기화할 수 있습니다.';
  end if;

  insert into public.app_settings (key, value)
  values ('brand_avatar', coalesce(p_avatar_url, ''))
  on conflict (key) do update set value = excluded.value;

  update public.buddy_posts
     set avatar_url = nullif(p_avatar_url, '')
   where nickname = '선데이프리다이빙';
end;
$$;

create or replace function public.fill_brand_avatar_on_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_avatar text;
begin
  if new.nickname = '선데이프리다이빙' and (new.avatar_url is null or new.avatar_url = '') then
    select value into v_avatar from public.app_settings where key = 'brand_avatar';
    if v_avatar is not null and v_avatar <> '' then
      new.avatar_url := v_avatar;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists buddy_posts_fill_brand_avatar on public.buddy_posts;
create trigger buddy_posts_fill_brand_avatar
  before insert on public.buddy_posts
  for each row execute function public.fill_brand_avatar_on_insert();

grant execute on function public.sync_my_avatar(text, text) to anon, authenticated;
grant execute on function public.admin_sync_brand_avatar(text) to authenticated;
drop function if exists public.admin_sync_brand_avatar(text, text);

-- ---------------------------------------------------------------------------
-- 3. 버디 댓글 (누구나 읽기/쓰기, 관리자만 삭제)
-- ---------------------------------------------------------------------------
create table if not exists public.buddy_comments (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references public.buddy_posts (id) on delete cascade,
  nickname   text not null default '익명'
               check (char_length(btrim(nickname)) between 1 and 20),
  content    text not null
               check (char_length(btrim(content)) between 1 and 150),
  created_at timestamptz not null default now()
);

create index if not exists buddy_comments_post_idx on public.buddy_comments (post_id, created_at);

alter table public.buddy_comments enable row level security;

drop policy if exists "comments_read_all"   on public.buddy_comments;
drop policy if exists "comments_insert_all" on public.buddy_comments;

create policy "comments_read_all"
  on public.buddy_comments for select
  to anon, authenticated
  using (true);

create policy "comments_insert_all"
  on public.buddy_comments for insert
  to anon, authenticated
  with check (
    char_length(btrim(content)) between 1 and 150
    and char_length(btrim(nickname)) between 1 and 20
  );

create or replace function public.admin_delete_buddy_comment(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception '관리자만 삭제할 수 있습니다.';
  end if;
  delete from public.buddy_comments where id = p_id;
end;
$$;

drop function if exists public.admin_delete_buddy_comment(text, uuid);

grant execute on function public.admin_delete_buddy_comment(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. 사용자별 개인 데이터 (v1.4.2 · 로그인하면 기기 간 자동 동기화)
--    · 로그인한 계정(auth.uid())만 자기 행을 읽고/쓸 수 있습니다.
--    · key : sfd.prefs / sfd.history / sfd.logbook / sfd.eq / sfd.licensePhoto
--    · client_updated_at : 기기에서 값을 바꾼 시각(ms). 충돌은 최신 값 우선
-- ---------------------------------------------------------------------------
create table if not exists public.user_state (
  user_id           uuid not null references auth.users (id) on delete cascade,
  key               text not null
                      check (key in ('sfd.prefs', 'sfd.history', 'sfd.logbook', 'sfd.eq', 'sfd.licensePhoto')),
  value             jsonb,
  client_updated_at bigint not null default 0,
  updated_at        timestamptz not null default now(),
  primary key (user_id, key)
);

alter table public.user_state add column if not exists client_updated_at bigint not null default 0;
alter table public.user_state add column if not exists updated_at timestamptz not null default now();

create index if not exists user_state_user_idx on public.user_state (user_id);

alter table public.user_state enable row level security;

revoke all on public.user_state from anon;
grant select, insert, update, delete on public.user_state to authenticated;
grant all on public.user_state to service_role;

drop policy if exists "user_state_select_own" on public.user_state;
drop policy if exists "user_state_insert_own" on public.user_state;
drop policy if exists "user_state_update_own" on public.user_state;
drop policy if exists "user_state_delete_own" on public.user_state;

create policy "user_state_select_own"
  on public.user_state for select
  to authenticated
  using (auth.uid() = user_id);

create policy "user_state_insert_own"
  on public.user_state for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "user_state_update_own"
  on public.user_state for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "user_state_delete_own"
  on public.user_state for delete
  to authenticated
  using (auth.uid() = user_id);

drop trigger if exists user_state_touch_updated_at on public.user_state;
create trigger user_state_touch_updated_at
  before update on public.user_state
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- 4. 기본 권한
--    v1.4.4: 일정은 SELECT 만 공개, 쓰기는 관리자 RPC 전용
-- ---------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select on public.schedules to anon, authenticated;
revoke insert, update, delete on public.schedules from anon, authenticated;
grant select, insert on public.buddy_posts to anon, authenticated;
revoke update, delete on public.buddy_posts from anon, authenticated;
grant select, insert on public.buddy_comments to anon, authenticated;
revoke update, delete on public.buddy_comments from anon, authenticated;


-- ============================================================================
--  v1.5.0 — 교육 (과정성취표 · 수업 신청 · 강사 알림함)
-- ============================================================================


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

-- ============================================================================
--  v1.5.1 — 수업 신청 장비대여 · 카풀 · 강사 알림 표시
-- ============================================================================
alter table public.course_requests
  add column if not exists rental_needed  boolean not null default false;
alter table public.course_requests
  add column if not exists rental_note    text    not null default '';
alter table public.course_requests
  add column if not exists carpool_needed boolean not null default false;

-- 신청 RPC — 장비대여 · 카풀 항목을 함께 받습니다.
drop function if exists public.submit_course_request(text, date, text, text);

create or replace function public.submit_course_request(
  p_pool           text,
  p_date           date,
  p_slot           text,
  p_fee_text       text,
  p_rental_needed  boolean default false,
  p_rental_note    text    default '',
  p_carpool_needed boolean default false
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
    user_id, email, student_name, level, pool, req_date, req_slot, fee_text,
    agreed_refund_policy, rental_needed, rental_note, carpool_needed
  ) values (
    v_uid, v_email, coalesce(nullif(btrim(v_course.student_name), ''), split_part(v_email, '@', 1)),
    v_course.level, p_pool, p_date, v_slot, coalesce(p_fee_text, ''), true,
    coalesce(p_rental_needed, false),
    case when coalesce(p_rental_needed, false) then btrim(coalesce(p_rental_note, '')) else '' end,
    coalesce(p_carpool_needed, false)
  )
  returning id into v_id;

  return v_id;
end;
$$;

grant execute on function public.submit_course_request(text, date, text, text, boolean, text, boolean) to authenticated;

-- 강사 알림 — 신청 본문에 [장비대여] · [카풀] 을 붙입니다.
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
  v_extra  text := '';
begin
  begin
    v_week := (array['일', '월', '화', '수', '목', '금', '토'])[extract(dow from new.req_date)::int + 1];
  exception when others then
    v_week := '';
  end;

  if new.rental_needed then
    v_extra := v_extra || ' [장비대여]';
    if coalesce(new.rental_note, '') <> '' then
      v_extra := v_extra || ' ' || new.rental_note;
    end if;
  end if;
  if new.carpool_needed then
    v_extra := v_extra || ' [카풀]';
  end if;

  v_title := '수업 신청 · ' || new.pool || ' ' ||
             to_char(new.req_date, 'MM/DD') ||
             case when v_week <> '' then '(' || v_week || ')' else '' end ||
             ' ' || new.req_slot;

  v_body := coalesce(nullif(btrim(new.student_name), ''), new.email) ||
            ' · ' || new.level ||
            ' · ' || new.pool || ' ' || to_char(new.req_date, 'YYYY-MM-DD') ||
            ' (' || v_week || ') ' || new.req_slot ||
            case when coalesce(new.fee_text, '') <> '' then ' · ' || new.fee_text else '' end ||
            v_extra ||
            ' · ' || new.email;

  insert into public.admin_notifications (request_id, title, body)
  values (new.id, v_title, v_body);

  return new;
end;
$$;

-- ============================================================================
--  v1.5.1b — 장비 렌탈 항목 · 금액 기록 · 강사 알림 금액 표시
-- ============================================================================
alter table public.course_requests
  add column if not exists rental_items jsonb   not null default '[]'::jsonb;
alter table public.course_requests
  add column if not exists entry_fee   integer not null default 0;
alter table public.course_requests
  add column if not exists rental_fee  integer not null default 0;
alter table public.course_requests
  add column if not exists carpool_fee integer not null default 0;
alter table public.course_requests
  add column if not exists total_fee   integer not null default 0;

drop function if exists public.submit_course_request(text, date, text, text, boolean, text, boolean);

create or replace function public.submit_course_request(
  p_pool           text,
  p_date           date,
  p_slot           text,
  p_fee_text       text,
  p_rental_items   jsonb   default '[]'::jsonb,
  p_rental_note    text    default '',
  p_carpool_needed boolean default false,
  p_entry_fee      integer default 0,
  p_rental_fee     integer default 0,
  p_carpool_fee    integer default 0,
  p_total_fee      integer default 0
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
  v_items  jsonb := case when jsonb_typeof(coalesce(p_rental_items, '[]'::jsonb)) = 'array'
                         then coalesce(p_rental_items, '[]'::jsonb)
                         else '[]'::jsonb end;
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
    user_id, email, student_name, level, pool, req_date, req_slot, fee_text,
    agreed_refund_policy, rental_needed, rental_note, carpool_needed,
    rental_items, entry_fee, rental_fee, carpool_fee, total_fee
  ) values (
    v_uid, v_email, coalesce(nullif(btrim(v_course.student_name), ''), split_part(v_email, '@', 1)),
    v_course.level, p_pool, p_date, v_slot, coalesce(p_fee_text, ''), true,
    jsonb_array_length(v_items) > 0,
    case when jsonb_array_length(v_items) > 0 then btrim(coalesce(p_rental_note, '')) else '' end,
    coalesce(p_carpool_needed, false),
    v_items,
    greatest(0, coalesce(p_entry_fee, 0)),
    greatest(0, coalesce(p_rental_fee, 0)),
    case when coalesce(p_carpool_needed, false) then greatest(0, coalesce(p_carpool_fee, 0)) else 0 end,
    greatest(0, coalesce(p_total_fee, 0))
  )
  returning id into v_id;

  return v_id;
end;
$$;

grant execute on function public.submit_course_request(text, date, text, text, jsonb, text, boolean, integer, integer, integer, integer) to authenticated;

-- 강사 알림 — 장비 목록 · 금액 · 총액을 본문에 담습니다.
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
  v_items  text := '';
  v_fee    text := '';
begin
  begin
    v_week := (array['일', '월', '화', '수', '목', '금', '토'])[extract(dow from new.req_date)::int + 1];
  exception when others then
    v_week := '';
  end;

  select string_agg(
           (e ->> 'label') ||
           case when coalesce((e ->> 'price')::int, 0) > 0
                then ' ' || to_char((e ->> 'price')::int, 'FM999,999') || '원'
                else ' 무료' end,
           ' · ')
    into v_items
    from jsonb_array_elements(case when jsonb_typeof(coalesce(new.rental_items, '[]'::jsonb)) = 'array'
                                   then new.rental_items else '[]'::jsonb end) e;

  if coalesce(new.entry_fee, 0) > 0 then
    v_fee := '입장료 ' || to_char(new.entry_fee, 'FM999,999') || '원';
  end if;
  if coalesce(new.rental_fee, 0) > 0 or v_items is not null then
    v_fee := v_fee || case when v_fee <> '' then ' · ' else '' end
             || '장비대여 ' || coalesce(v_items, '없음')
             || case when coalesce(new.rental_fee, 0) > 0
                     then ' / ' || to_char(new.rental_fee, 'FM999,999') || '원' else '' end;
  end if;
  if coalesce(new.carpool_needed, false) then
    v_fee := v_fee || case when v_fee <> '' then ' · ' else '' end
             || '카풀 ' || to_char(coalesce(new.carpool_fee, 0), 'FM999,999') || '원';
  end if;
  if coalesce(new.total_fee, 0) > 0 then
    v_fee := v_fee || case when v_fee <> '' then ' · ' else '' end
             || '총 ' || to_char(new.total_fee, 'FM999,999') || '원';
  end if;
  if coalesce(new.rental_note, '') <> '' then
    v_fee := v_fee || ' · 요청: ' || new.rental_note;
  end if;

  v_title := '수업 신청 · ' || new.pool || ' ' ||
             to_char(new.req_date, 'MM/DD') ||
             case when v_week <> '' then '(' || v_week || ')' else '' end ||
             ' ' || new.req_slot;

  v_body := coalesce(nullif(btrim(new.student_name), ''), new.email) ||
            ' · ' || new.level ||
            ' · ' || new.pool || ' ' || to_char(new.req_date, 'YYYY-MM-DD') ||
            ' (' || v_week || ') ' || new.req_slot ||
            case when v_fee <> '' then ' · ' || v_fee else '' end ||
            ' · ' || new.email;

  insert into public.admin_notifications (request_id, title, body)
  values (new.id, v_title, v_body);

  return new;
end;
$$;
-- ============================================================================
--  선데이프리다이빙 PWA — v1.7.0 마이그레이션
--  · 교육 탭 「수업 신청」 란에서 자율연습도 신청할 수 있게 한다.
--    - course_requests 에 request_kind('수업' / '자율연습') 칸 추가 (기존 행은 '수업')
--    - submit_course_request(...) 에 p_request_kind 추가
--    - 강사 알림 제목을 자율연습이면 '자율연습 신청 · …' 으로 남긴다
--  ※ 여러 번 실행해도 안전하도록 작성했습니다.
-- ============================================================================

alter table public.course_requests
  add column if not exists request_kind text not null default '수업';

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.course_requests'::regclass
       and conname = 'course_requests_request_kind_check'
  ) then
    alter table public.course_requests
      add constraint course_requests_request_kind_check
      check (request_kind in ('수업', '자율연습'));
  end if;
end $$;

create index if not exists course_requests_kind_idx
  on public.course_requests (request_kind, req_date);

-- ---------------------------------------------------------------------------
-- 신청 접수 RPC — p_request_kind 를 마지막 인자로 추가 (기본값 '수업')
-- ---------------------------------------------------------------------------
drop function if exists public.submit_course_request(text, date, text, text, jsonb, text, boolean, integer, integer, integer, integer);

create or replace function public.submit_course_request(
  p_pool           text,
  p_date           date,
  p_slot           text,
  p_fee_text       text,
  p_rental_items   jsonb   default '[]'::jsonb,
  p_rental_note    text    default '',
  p_carpool_needed boolean default false,
  p_entry_fee      integer default 0,
  p_rental_fee     integer default 0,
  p_carpool_fee    integer default 0,
  p_total_fee      integer default 0,
  p_request_kind   text    default '수업'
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
  v_kind   text := case when btrim(coalesce(p_request_kind, '')) = '자율연습' then '자율연습' else '수업' end;
  v_items  jsonb := case when jsonb_typeof(coalesce(p_rental_items, '[]'::jsonb)) = 'array'
                         then coalesce(p_rental_items, '[]'::jsonb)
                         else '[]'::jsonb end;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;
  if p_pool not in ('이론', '잠실', '딥스테이션') then
    raise exception '신청할 수업을 확인해 주세요.';
  end if;
  if v_kind = '자율연습' and p_pool = '이론' then
    raise exception '자율연습은 잠실·딥스테이션에서만 신청할 수 있습니다.';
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
    user_id, email, student_name, level, pool, req_date, req_slot, fee_text,
    agreed_refund_policy, rental_needed, rental_note, carpool_needed,
    rental_items, entry_fee, rental_fee, carpool_fee, total_fee, request_kind
  ) values (
    v_uid, v_email, coalesce(nullif(btrim(v_course.student_name), ''), split_part(v_email, '@', 1)),
    v_course.level, p_pool, p_date, v_slot, coalesce(p_fee_text, ''), true,
    jsonb_array_length(v_items) > 0,
    case when jsonb_array_length(v_items) > 0 then btrim(coalesce(p_rental_note, '')) else '' end,
    coalesce(p_carpool_needed, false),
    v_items,
    greatest(0, coalesce(p_entry_fee, 0)),
    greatest(0, coalesce(p_rental_fee, 0)),
    case when coalesce(p_carpool_needed, false) then greatest(0, coalesce(p_carpool_fee, 0)) else 0 end,
    greatest(0, coalesce(p_total_fee, 0)),
    v_kind
  )
  returning id into v_id;

  return v_id;
end;
$$;

grant execute on function public.submit_course_request(text, date, text, text, jsonb, text, boolean, integer, integer, integer, integer, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 강사 알림 — 자율연습이면 제목·본문에 '자율연습'을 붙인다.
-- ---------------------------------------------------------------------------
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
  v_items  text := '';
  v_fee    text := '';
  v_kind   text := case when coalesce(new.request_kind, '수업') = '자율연습' then '자율연습' else '수업' end;
begin
  begin
    v_week := (array['일', '월', '화', '수', '목', '금', '토'])[extract(dow from new.req_date)::int + 1];
  exception when others then
    v_week := '';
  end;

  select string_agg(
           (e ->> 'label') ||
           case when coalesce((e ->> 'price')::int, 0) > 0
                then ' ' || to_char((e ->> 'price')::int, 'FM999,999') || '원'
                else ' 무료' end,
           ' · ')
    into v_items
    from jsonb_array_elements(case when jsonb_typeof(coalesce(new.rental_items, '[]'::jsonb)) = 'array'
                                   then new.rental_items else '[]'::jsonb end) e;

  if coalesce(new.entry_fee, 0) > 0 then
    v_fee := '입장료 ' || to_char(new.entry_fee, 'FM999,999') || '원';
  end if;
  if coalesce(new.rental_fee, 0) > 0 or v_items is not null then
    v_fee := v_fee || case when v_fee <> '' then ' · ' else '' end
             || '장비대여 ' || coalesce(v_items, '없음')
             || case when coalesce(new.rental_fee, 0) > 0
                     then ' / ' || to_char(new.rental_fee, 'FM999,999') || '원' else '' end;
  end if;
  if coalesce(new.carpool_needed, false) then
    v_fee := v_fee || case when v_fee <> '' then ' · ' else '' end
             || '카풀 ' || to_char(coalesce(new.carpool_fee, 0), 'FM999,999') || '원';
  end if;
  if coalesce(new.total_fee, 0) > 0 then
    v_fee := v_fee || case when v_fee <> '' then ' · ' else '' end
             || '총 ' || to_char(new.total_fee, 'FM999,999') || '원';
  end if;
  if coalesce(new.rental_note, '') <> '' then
    v_fee := v_fee || ' · 요청: ' || new.rental_note;
  end if;

  v_title := v_kind || ' 신청 · ' || new.pool || ' ' ||
             to_char(new.req_date, 'MM/DD') ||
             case when v_week <> '' then '(' || v_week || ')' else '' end ||
             ' ' || new.req_slot;

  v_body := coalesce(nullif(btrim(new.student_name), ''), new.email) ||
            ' · ' || new.level ||
            case when v_kind = '자율연습' then ' · 자율연습 (회차 미차감)' else '' end ||
            ' · ' || new.pool || ' ' || to_char(new.req_date, 'YYYY-MM-DD') ||
            ' (' || v_week || ') ' || new.req_slot ||
            case when v_fee <> '' then ' · ' || v_fee else '' end ||
            ' · ' || new.email;

  insert into public.admin_notifications (request_id, title, body)
  values (new.id, v_title, v_body);

  return new;
end;
$$;
