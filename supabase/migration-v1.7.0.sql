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
