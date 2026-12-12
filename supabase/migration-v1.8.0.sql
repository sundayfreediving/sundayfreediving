-- =========================================================
-- v1.8.0 · AIDA EOS 실시간 연동 (eos-sync) 매핑 캐시
-- ---------------------------------------------------------
-- 앱 성취표를 저장할 때마다 EOS Classbook 의 어느 코스·학생인지
-- 다시 찾지 않도록, 처음 매칭된 classbook id 와 EOS 학생 uuid 를 남긴다.
-- (checklist JSON 은 저장할 때마다 새로 만들어져 캐시를 담아 둘 수 없다.)
-- =========================================================

alter table public.student_courses add column if not exists eos_course_id text;
alter table public.student_courses add column if not exists eos_student_id text;
alter table public.student_courses add column if not exists eos_synced_at timestamptz;

comment on column public.student_courses.eos_course_id is 'AIDA EOS classbook id (eos-sync 가 마지막으로 확인한 코스)';
comment on column public.student_courses.eos_student_id is 'AIDA EOS course 안의 학생 uuid';
comment on column public.student_courses.eos_synced_at is '마지막으로 EOS 동기화를 확인한 시각';
