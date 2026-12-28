-- ============================================================================
--  선데이프리다이빙 PWA — v1.8.17 마이그레이션
--  1) 딥스 예약번호 하나를 여러 일정에 연결할 수 있게 한다
--     · 예: 예약 R2026122816173504 하나에 두 교육생 →
--       '14:00 딥스 개인트레이닝 암갈란님' 과 '14:00 딥스 자율연습 마랄님' 두 일정에 각각 연결
--  2) 기존: deepstation_reservations.rez_id UNIQUE — 예약번호 1건은 일정 1개에만 연결됐다
--     변경: UNIQUE (rez_id, schedule_id) + UNIQUE (schedule_id)
--       · 같은 rez_id 를 여러 schedule_id 에 각각 한 행씩 연결할 수 있다
--       · 한 일정에는 한 예약만 연결된다 (Edge Function link 의 on_conflict=schedule_id 기준)
--  3) deepstation_pledges(제출 기록)는 rez_id·user_id 기준 그대로 — 연결이 여러 행이어도 제출은 한 사람당 한 건
--  ※ 여러 번 실행해도 안전합니다.
-- ============================================================================

-- 1) 예약번호 단독 UNIQUE 제거
alter table public.deepstation_reservations
  drop constraint if exists deepstation_reservations_rez_id_key;

-- 2) (예약번호, 일정) 복합 UNIQUE
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.deepstation_reservations'::regclass
       and conname = 'deepstation_reservations_rez_schedule_key'
  ) then
    alter table public.deepstation_reservations
      add constraint deepstation_reservations_rez_schedule_key unique (rez_id, schedule_id);
  end if;
end $$;

-- 3) 일정 단독 UNIQUE — 일정 하나에는 한 예약만
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.deepstation_reservations'::regclass
       and conname = 'deepstation_reservations_schedule_key'
  ) then
    alter table public.deepstation_reservations
      add constraint deepstation_reservations_schedule_key unique (schedule_id);
  end if;
end $$;
