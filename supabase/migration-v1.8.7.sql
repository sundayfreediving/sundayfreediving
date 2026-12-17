-- ============================================================================
--  선데이프리다이빙 PWA — v1.8.7 마이그레이션
--  · 딥스테이션 이용규정서약서를 앱에서 바로 작성·제출 (deepstation_reservations / deepstation_pledges)
--  · 강사가 딥스 예약번호(R...)를 앱 일정에 연결하면, 그 수업 교육생에게 서약서 팝업이 자동으로 뜹니다.
--  · 쓰기는 Edge Function `deepstation-pledge`(service_role)만 합니다. 앱은 읽기만 합니다.
--  ※ 여러 번 실행해도 안전하도록 작성했습니다.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. 딥스테이션 예약 ↔ 앱 일정 연결
--    · rez_id    : 딥스테이션 예약번호 (예: R2026121716391147)
--    · class_date / time_text : 딥스테이션 서약서 페이지가 알려 주는 이용일·이용시간
--      (예: 2026-12-21 / 14:00-17:00) — 제출할 때 이 값을 그대로 보냅니다.
-- ---------------------------------------------------------------------------
create table if not exists public.deepstation_reservations (
  id          uuid primary key default gen_random_uuid(),
  schedule_id uuid references public.schedules (id) on delete cascade,
  rez_id      text not null unique check (rez_id ~ '^R[0-9]{8,20}$'),
  class_date  date not null,
  time_text   text not null default '' check (char_length(time_text) <= 40),
  memo        text not null default '' check (char_length(memo) <= 200),
  created_by  uuid,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists deepstation_reservations_date_idx
  on public.deepstation_reservations (class_date);
create index if not exists deepstation_reservations_schedule_idx
  on public.deepstation_reservations (schedule_id);

drop trigger if exists deepstation_reservations_touch_updated_at on public.deepstation_reservations;
create trigger deepstation_reservations_touch_updated_at
  before update on public.deepstation_reservations
  for each row execute function public.touch_updated_at();

alter table public.deepstation_reservations enable row level security;

revoke all on public.deepstation_reservations from anon, authenticated;
grant select on public.deepstation_reservations to authenticated;
grant all on public.deepstation_reservations to service_role;

-- 로그인한 사용자(교육생 포함)는 연결 정보를 읽을 수 있습니다 — 팝업을 띄우기 위해서입니다.
drop policy if exists "deepstation_reservations_read_auth" on public.deepstation_reservations;
create policy "deepstation_reservations_read_auth"
  on public.deepstation_reservations for select
  to authenticated
  using (true);

-- ---------------------------------------------------------------------------
-- 2. 제출 기록
--    · 계정 1명 = 예약 1건당 1행. 다시 제출하면 덮어씁니다.
--    · status : submitted(제출 완료) / unverified(보냈지만 딥스 화면에서 확인 안 됨) / failed(실패)
--    · sign_data 는 저장하지 않습니다 — 서명 원본은 딥스테이션으로만 보냅니다.
-- ---------------------------------------------------------------------------
create table if not exists public.deepstation_pledges (
  id             uuid primary key default gen_random_uuid(),
  rez_id         text not null,
  schedule_id    uuid references public.schedules (id) on delete set null,
  user_id        uuid references auth.users (id) on delete set null,
  student_name   text not null default '',
  student_email  text not null default '',
  phone          text not null default '',
  birth          text not null default '',
  sex            text not null default '',
  license_level  text not null default '',
  health_history text not null default '',
  health_etc     text not null default '',
  cnf_agree      text not null default '',
  buddy_name     text not null default '',
  target_date    date,
  time_text      text not null default '',
  status         text not null default 'submitted'
                   check (status in ('submitted', 'unverified', 'failed')),
  message        text not null default '',
  http_status    integer,
  response_note  text not null default '',
  submitted_at   timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists deepstation_pledges_rez_idx
  on public.deepstation_pledges (rez_id);
create unique index if not exists deepstation_pledges_rez_user_key
  on public.deepstation_pledges (rez_id, user_id);
create index if not exists deepstation_pledges_schedule_idx
  on public.deepstation_pledges (schedule_id);

drop trigger if exists deepstation_pledges_touch_updated_at on public.deepstation_pledges;
create trigger deepstation_pledges_touch_updated_at
  before update on public.deepstation_pledges
  for each row execute function public.touch_updated_at();

alter table public.deepstation_pledges enable row level security;

revoke all on public.deepstation_pledges from anon, authenticated;
grant select on public.deepstation_pledges to authenticated;
grant all on public.deepstation_pledges to service_role;

-- 본인 제출 기록 / 강사는 전체
drop policy if exists "deepstation_pledges_select_own_or_admin" on public.deepstation_pledges;
create policy "deepstation_pledges_select_own_or_admin"
  on public.deepstation_pledges for select
  to authenticated
  using (public.is_admin() or auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 3. 강사용 연결 해제 (연결은 Edge Function 이 합니다 — 예약번호를 딥스 페이지에서 확인한 뒤 저장)
-- ---------------------------------------------------------------------------
create or replace function public.admin_unlink_deepstation_reservation(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception '강사 계정만 연결을 해제할 수 있습니다.';
  end if;
  delete from public.deepstation_reservations where id = p_id;
end;
$$;

grant execute on function public.admin_unlink_deepstation_reservation(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. 제출 현황 요약 (강사 화면 — 예약 1건당 제출 인원)
-- ---------------------------------------------------------------------------
create or replace function public.deepstation_pledge_counts(p_rez_id text)
returns table (status text, cnt integer)
language sql
stable
security definer
set search_path = public
as $$
  select p.status, count(*)::integer
    from public.deepstation_pledges p
   where p.rez_id = p_rez_id
     and public.is_admin()
   group by p.status;
$$;

grant execute on function public.deepstation_pledge_counts(text) to authenticated;
