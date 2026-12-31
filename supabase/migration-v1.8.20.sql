-- ============================================================================
--  선데이프리다이빙 PWA — v1.8.20 마이그레이션
--  본인이 보낸 채팅 메시지를 본인이 삭제할 수 있게 한다.
--
--  · v1.8.9 에서 chat_messages 의 authenticated 권한은 select, insert 뿐이고
--    (revoke all → grant select, insert), DELETE 정책도 강사(is_admin()) 전용
--    chat_messages_admin_delete 하나뿐이었다 → 본인 메시지를 지우려 하면
--    'permission denied for table chat_messages' (42501) 가 났다.
--  · (1) authenticated 에게 DELETE 권한을 열고
--    (2) user_id = auth.uid() 인 행만 지울 수 있는 정책 chat_messages_own_delete 를 더한다.
--  · 기존 강사 정책(chat_messages_admin_delete)은 그대로 둔다 — permissive 정책은
--    OR 로 합쳐져서 강사는 예전처럼 어느 메시지든 지울 수 있다.
--  · chat_messages 를 지우면 Realtime(subscription: postgres_changes DELETE)이
--    열려 있는 화면에 바로 반영된다 (replica identity full, v1.8.9 그대로).
--  ※ 여러 번 실행해도 안전합니다.
-- ============================================================================

grant delete on public.chat_messages to authenticated;

drop policy if exists "chat_messages_own_delete" on public.chat_messages;
create policy "chat_messages_own_delete"
  on public.chat_messages for delete
  to authenticated
  using (auth.uid() is not null and user_id = auth.uid());

-- PostgREST 스키마 캐시 새로 고침 (정책·권한이 앱에 바로 보이도록)
notify pgrst, 'reload schema';
