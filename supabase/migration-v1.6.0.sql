-- ============================================================================
--  선데이프리다이빙 PWA — v1.6.0 마이그레이션
--  · AIDA 면책동의서 · 의료진술서를 교육 탭에서 작성·저장 (student_documents)
--  · 저장하면 강사 알림함(admin_notifications)에 제출 알림이 자동으로 생깁니다.
--  ※ 여러 번 실행해도 안전하도록 작성했습니다.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. 서류 저장 테이블
--    · 계정 1개 = 서류 종류별 1건 (다시 쓰면 덮어씁니다)
--    · payload  : 문항 응답·이름·생년월일·동의 여부 등
--    · signature_data / guardian_signature_data : 손사인 PNG (data URL)
-- ---------------------------------------------------------------------------
create table if not exists public.student_documents (
  id                      uuid primary key default gen_random_uuid(),
  user_id                 uuid not null references auth.users (id) on delete cascade,
  email                   text not null default '',
  student_name            text not null default '',
  doc_type                text not null check (doc_type in ('waiver', 'medical')),
  payload                 jsonb not null default '{}'::jsonb,
  signature_data          text not null default '',
  guardian_signature_data text not null default '',
  signed_date             date not null default current_date,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  unique (user_id, doc_type)
);

create index if not exists student_documents_user_idx
  on public.student_documents (user_id, doc_type);
create index if not exists student_documents_email_idx
  on public.student_documents (lower(email));
create index if not exists student_documents_name_idx
  on public.student_documents (student_name);

drop trigger if exists student_documents_touch_updated_at on public.student_documents;
create trigger student_documents_touch_updated_at
  before update on public.student_documents
  for each row execute function public.touch_updated_at();

alter table public.student_documents enable row level security;

revoke all on public.student_documents from anon, authenticated;
grant select on public.student_documents to authenticated;
grant all on public.student_documents to service_role;

-- 본인 서류 조회 / 강사는 전체 조회
drop policy if exists "student_documents_select_own_or_admin" on public.student_documents;
create policy "student_documents_select_own_or_admin"
  on public.student_documents for select
  to authenticated
  using (public.is_admin() or auth.uid() = user_id);

-- 작성·수정은 아래 save_student_document() RPC 로만 (직접 insert/update 차단)
drop policy if exists "student_documents_update_admin" on public.student_documents;
create policy "student_documents_update_admin"
  on public.student_documents for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "student_documents_delete_admin" on public.student_documents;
create policy "student_documents_delete_admin"
  on public.student_documents for delete
  to authenticated
  using (public.is_admin());

-- ---------------------------------------------------------------------------
-- 2. 본인 서류 저장 (작성 · 수정)
-- ---------------------------------------------------------------------------
create or replace function public.save_student_document(
  p_doc_type                text,
  p_student_name            text,
  p_payload                 jsonb,
  p_signature_data          text,
  p_guardian_signature_data text default '',
  p_signed_date             date default current_date
)
returns public.student_documents
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid   uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_name  text := btrim(coalesce(p_student_name, ''));
  v_sig   text := coalesce(p_signature_data, '');
  v_row   public.student_documents;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;
  if p_doc_type not in ('waiver', 'medical') then
    raise exception '서류 종류를 확인해 주세요.';
  end if;
  if v_name = '' then
    raise exception '성명을 입력해 주세요.';
  end if;
  if char_length(v_name) > 30 then
    raise exception '성명은 30자까지 입력할 수 있습니다.';
  end if;
  if char_length(v_sig) < 40 then
    raise exception '서명을 해 주세요.';
  end if;

  insert into public.student_documents (
    user_id, email, student_name, doc_type, payload,
    signature_data, guardian_signature_data, signed_date
  ) values (
    v_uid, v_email, v_name, p_doc_type, coalesce(p_payload, '{}'::jsonb),
    v_sig, coalesce(p_guardian_signature_data, ''),
    coalesce(p_signed_date, current_date)
  )
  on conflict (user_id, doc_type) do update
    set student_name            = excluded.student_name,
        email                   = excluded.email,
        payload                 = excluded.payload,
        signature_data          = excluded.signature_data,
        guardian_signature_data = excluded.guardian_signature_data,
        signed_date             = excluded.signed_date,
        updated_at              = now()
  returning * into v_row;

  return v_row;
end;
$$;

grant execute on function public.save_student_document(text, text, jsonb, text, text, date) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. 강사 알림함 — 서류 제출 알림
--    · 기존 알림(request_id)에 종류(kind)와 서류(doc_id)를 붙입니다.
-- ---------------------------------------------------------------------------
alter table public.admin_notifications
  add column if not exists kind text not null default 'request';
alter table public.admin_notifications
  add column if not exists doc_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'admin_notifications_doc_id_fkey'
  ) then
    alter table public.admin_notifications
      add constraint admin_notifications_doc_id_fkey
      foreign key (doc_id) references public.student_documents (id) on delete cascade;
  end if;
end
$$;

create index if not exists admin_notifications_doc_idx
  on public.admin_notifications (doc_id, created_at desc);

create or replace function public.notify_admin_on_student_document()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_label text;
  v_who   text;
  v_yes   integer := 0;
  v_title text;
  v_body  text;
begin
  v_label := case new.doc_type
               when 'waiver'  then '면책동의서'
               when 'medical' then '의료진술서'
               else new.doc_type
             end;
  v_who := coalesce(nullif(btrim(new.student_name), ''), new.email);

  if new.doc_type = 'medical' then
    begin
      select count(*) into v_yes
        from jsonb_each_text(coalesce(new.payload -> 'answers', '{}'::jsonb)) e
       where e.value = 'yes';
    exception when others then
      v_yes := 0;
    end;
  end if;

  v_title := '서류 제출 · ' || v_label || ' · ' || v_who;
  v_body  := v_who
             || ' · ' || v_label
             || ' · ' || to_char(new.signed_date, 'YYYY-MM-DD') || ' 서명'
             || case when new.doc_type = 'medical' and v_yes > 0
                     then ' · 예 ' || v_yes || '건 (의사 확인 필요)'
                     else '' end
             || case when coalesce(new.guardian_signature_data, '') <> ''
                     then ' · 보호자 서명 있음' else '' end
             || ' · ' || new.email;

  -- 같은 서류의 지난 알림은 목록에서 내리고 새 알림 한 건만 남깁니다.
  update public.admin_notifications
     set is_deleted = true, is_read = true
   where doc_id = new.id and is_deleted = false;

  insert into public.admin_notifications (doc_id, kind, title, body)
  values (new.id, 'document', v_title, v_body);

  return new;
end;
$$;

drop trigger if exists student_documents_notify_admin on public.student_documents;
create trigger student_documents_notify_admin
  after insert or update on public.student_documents
  for each row execute function public.notify_admin_on_student_document();
