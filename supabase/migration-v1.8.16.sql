-- ============================================================================
--  선데이프리다이빙 PWA — v1.8.16 마이그레이션
--  1) 수업이 끝나도 수업채팅을 계속 쓸 수 있게 — 세션 방의 '종료 시각 지나면 읽기 전용'을 없앤다.
--     · chat_room_writable(): closes_at 조건 제거 (참여자·강사는 언제든 메시지 작성 가능)
--  2) 강사(대표님)가 요청하면 채팅방을 지울 수 있게 —
--     · chat_rooms DELETE 권한 + 강사 전용 삭제 정책 (chat_messages 는 room_id on delete cascade)
--  ※ 여러 번 실행해도 안전합니다.
-- ============================================================================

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
           and (public.is_admin() or public.is_schedule_participant(r.schedule_id))
         )
       )
  );
$$;

grant execute on function public.chat_room_writable(uuid) to authenticated;

-- 채팅방 삭제: 강사 계정만 (정책이 강사 여부를 판정하고, authenticated 에게 DELETE 권한만 연다)
grant delete on public.chat_rooms to authenticated;

drop policy if exists "chat_rooms_admin_delete" on public.chat_rooms;
create policy "chat_rooms_admin_delete"
  on public.chat_rooms for delete
  to authenticated
  using (public.is_admin());
