-- =========================================================
-- v1.8.4 · 구글 `수업일정` 캘린더 실시간 연동 (gcal-sync)
-- ---------------------------------------------------------
-- 1) schedules 에 gcal_uid 컬럼을 더한다.
--    · 구글 캘린더 VEVENT 의 UID 를 그대로 담는다(비공개 iCal 주소는 서버 시크릿에만 있다).
--    · 앱에서 직접 등록한 일정(gcal_uid is null)은 gcal-sync 가 건드리지 않는다.
-- 2) 같은 UID 가 두 번 들어가지 않도록 부분 유니크 인덱스를 만든다.
-- 3) 화면에 남아 있던 '네이버 [공유] 교육일정 연동' 안내 문구를 기존 메모에서 지운다.
--    (v1.8.4 부터 수업일정의 원본은 구글 `수업일정` 캘린더 하나뿐이다.)
-- 여러 번 실행해도 안전합니다.
-- =========================================================

alter table public.schedules add column if not exists gcal_uid text;

create unique index if not exists schedules_gcal_uid_idx
  on public.schedules (gcal_uid)
  where gcal_uid is not null;

comment on column public.schedules.gcal_uid is
  '구글 수업일정 캘린더 VEVENT UID (gcal-sync 가 채운다. null = 앱에서 직접 등록한 일정)';

-- gcal-sync(서버 service role)가 일정을 읽고 쓰고, 마지막 동기화 시각을
-- app_settings 에 남길 수 있도록 권한을 준다. (앱에 공개되는 anon 권한은 그대로)
grant select, insert, update, delete on public.schedules to service_role;
grant select, insert, update on public.app_settings to service_role;

-- 기존 메모에서 네이버 캘린더 안내만 걷어 낸다. 남는 메모가 없으면 null.
update public.schedules
   set notes = nullif(
         btrim(
           regexp_replace(
             regexp_replace(
               coalesce(notes, ''),
               '네이버\s*\[?\s*공유\s*\]?\s*교육일정\s*연동',
               '',
               'g'
             ),
             '^\s*[·,;/|-]+\s*|\s*[·,;/|-]+\s*$',
             '',
             'g'
           )
         ),
         ''
       )
 where notes ~ '네이버\s*\[?\s*공유\s*\]?\s*교육일정\s*연동';
