-- ============================================================================
--  선데이프리다이빙 PWA — v1.5.1 마이그레이션
--  · 수업 신청에 장비대여 / 카풀 신청란 추가
--  · 강사 알림에 [장비대여] · [카풀] 표시
--  ※ 여러 번 실행해도 안전하도록 작성했습니다.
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
