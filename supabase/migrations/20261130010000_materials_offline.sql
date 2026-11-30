-- 영상 대신 PDF 자료 + 오프라인 수업
--
-- 구매 방식 값은 그대로 쓴다(주문·정산 기록과 그로블 결제창 링크가 이 값을 쓴다).
--   video = 자료, study = 자료 + 오프라인 수업(정원은 study_group_capacity, 가격은 study_group_price)
--
-- 1. lecture_materials: 선배가 올린 PDF. 원본은 비공개 버킷 lecture-materials/{lecture_id}/{id}.pdf
--    수강생은 원본을 직접 받지 못한다. 서버(/api/materials/[id])가 받는 사람 학번을 찍은 사본을
--    material-copies 버킷에 만들고, 잠깐 쓸 수 있는 주소로 내려준다.
-- 2. material_downloads: 누가 언제 받았는지 (환불·유출 확인용). 서버(service_role)만 쓴다.
-- 3. lecture_offline_chats: 오프라인 수업 오픈채팅 링크. 자료+오프라인 수강생·강의 주인·운영자만 본다.
-- chapters·chapter_progress(영상 목차·진도)는 더 쓰지 않지만 기록은 남겨 둔다.

-- ─── 헬퍼 ─────────────────────────────────────────────────

-- 강의 내용을 고칠 수 있는지: 내 강의이고 판매 전(초안·검수 중·반려), 또는 운영자
create function private.can_edit_lecture(p_lecture_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select private.is_admin()) or exists (
    select 1 from public.lectures
    where id = p_lecture_id
      and instructor_id = (select private.my_instructor_id())
      and status in ('draft', 'reviewing', 'rejected')
  );
$$;

revoke execute on function private.can_edit_lecture(text) from public, anon;
grant execute on function private.can_edit_lecture(text) to authenticated, service_role;

-- ─── 버킷 ─────────────────────────────────────────────────

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('lecture-materials', 'lecture-materials', false, 10485760, array['application/pdf']),
  ('material-copies', 'material-copies', false, 20971520, array['application/pdf'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "강의 자료: 판매 전 내 강의 폴더에만 올리기" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'lecture-materials'
    and (select private.can_edit_lecture((storage.foldername(name))[1]))
    and lower(storage.extension(name)) = 'pdf'
  );

create policy "강의 자료: 강의 주인·운영자만 원본 조회" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'lecture-materials'
    and ((select private.owns_lecture((storage.foldername(name))[1])) or (select private.is_admin()))
  );

create policy "강의 자료: 판매 전에만 지우기" on storage.objects
  for delete to authenticated
  using (bucket_id = 'lecture-materials' and (select private.can_edit_lecture((storage.foldername(name))[1])));

-- material-copies는 서버만 쓴다 (정책 없음)

-- ─── 자료 ─────────────────────────────────────────────────

create table public.lecture_materials (
  id uuid primary key,
  lecture_id text not null references public.lectures (id) on delete cascade,
  position smallint not null default 0 check (position >= 0),
  title text not null check (char_length(btrim(title)) between 1 and 60),
  file_path text not null unique,
  file_size integer check (file_size >= 0),
  page_count integer check (page_count > 0),
  is_preview boolean not null default false,
  created_at timestamptz not null default now()
);

create index lecture_materials_lecture on public.lecture_materials (lecture_id, position, created_at);

alter table public.lecture_materials enable row level security;

-- 경로는 숨긴다. 쪽수(page_count)는 서버가 PDF를 열어 보고 채운다
revoke all on public.lecture_materials from anon, authenticated;
grant select (id, lecture_id, position, title, file_size, page_count, is_preview, created_at) on public.lecture_materials to anon, authenticated;
grant insert (id, lecture_id, position, title, is_preview) on public.lecture_materials to authenticated;
grant update (position, title, is_preview) on public.lecture_materials to authenticated;
grant delete on public.lecture_materials to authenticated;

create policy "강의가 보이면 자료 목록 조회" on public.lecture_materials
  for select to anon, authenticated
  using (exists (select 1 from public.lectures l where l.id = lecture_id));

create policy "판매 전 내 강의에만 자료 추가" on public.lecture_materials
  for insert to authenticated
  with check ((select private.can_edit_lecture(lecture_id)));

create policy "판매 전 내 강의 자료만 수정" on public.lecture_materials
  for update to authenticated
  using ((select private.can_edit_lecture(lecture_id)))
  with check ((select private.can_edit_lecture(lecture_id)));

create policy "판매 전 내 강의 자료만 삭제" on public.lecture_materials
  for delete to authenticated
  using ((select private.can_edit_lecture(lecture_id)));

-- 자료 추가: 파일을 먼저 올리고 그 id로 등록한다. 경로·크기는 서버가 정한다
create function private.prepare_material()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_size bigint;
begin
  new.title := btrim(new.title);
  if tg_op = 'UPDATE' then
    return new;
  end if;

  new.file_path := new.lecture_id || '/' || new.id::text || '.pdf';
  new.created_at := now();
  if current_user in ('authenticated', 'anon') then
    new.page_count := null;
    if (select count(*) from public.lecture_materials where lecture_id = new.lecture_id) >= 20 then
      raise exception '자료는 강의마다 20개까지 올릴 수 있어요.' using errcode = 'P0001', hint = 'too_many_materials';
    end if;
  end if;

  select (o.metadata ->> 'size')::bigint into v_size
  from storage.objects o
  where o.bucket_id = 'lecture-materials' and o.name = new.file_path;
  if not found then
    raise exception 'PDF를 먼저 올려 주세요.' using errcode = 'P0001', hint = 'file_required';
  end if;
  new.file_size := v_size;
  return new;
end;
$$;

create trigger lecture_materials_prepare
  before insert or update on public.lecture_materials
  for each row execute function private.prepare_material();

-- ─── 받은 기록 ────────────────────────────────────────────

create table public.material_downloads (
  id bigint generated always as identity primary key,
  material_id uuid not null references public.lecture_materials (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  copy_path text, -- 학번을 찍은 사본 (material-copies). 지우면 null
  downloaded_at timestamptz not null default now()
);

create index material_downloads_user on public.material_downloads (user_id, downloaded_at desc);
create index material_downloads_material on public.material_downloads (material_id);
create index material_downloads_copies on public.material_downloads (downloaded_at) where copy_path is not null;

alter table public.material_downloads enable row level security;

revoke all on public.material_downloads from anon, authenticated;
grant select (id, material_id, user_id, downloaded_at) on public.material_downloads to authenticated;

create policy "본인 또는 운영자 조회" on public.material_downloads
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

-- ─── 오프라인 수업 오픈채팅 ───────────────────────────────

create table public.lecture_offline_chats (
  lecture_id text primary key references public.lectures (id) on delete cascade,
  url text not null check (url ~ '^https://open\.kakao\.com/[A-Za-z0-9/_-]+$'),
  updated_at timestamptz not null default now()
);

alter table public.lecture_offline_chats enable row level security;

revoke all on public.lecture_offline_chats from anon, authenticated;
grant select, delete on public.lecture_offline_chats to authenticated;
grant insert (lecture_id, url) on public.lecture_offline_chats to authenticated;
grant update (url) on public.lecture_offline_chats to authenticated;

create policy "오프라인 수강생·강의 주인·운영자 조회" on public.lecture_offline_chats
  for select to authenticated
  using (
    (select private.owns_lecture(lecture_id))
    or (select private.is_admin())
    or exists (
      select 1 from public.enrollments e
      where e.user_id = (select auth.uid()) and e.lecture_id = lecture_offline_chats.lecture_id
        and e.option = 'study' and e.revoked_at is null
    )
  );

-- 판매 중에도 강의 주인이 링크를 바꿀 수 있다 (채팅방을 새로 만들 때)
create policy "강의 주인·운영자 등록" on public.lecture_offline_chats
  for insert to authenticated
  with check ((select private.owns_lecture(lecture_id)) or (select private.is_admin()));

create policy "강의 주인·운영자 수정" on public.lecture_offline_chats
  for update to authenticated
  using ((select private.owns_lecture(lecture_id)) or (select private.is_admin()))
  with check ((select private.owns_lecture(lecture_id)) or (select private.is_admin()));

create policy "강의 주인·운영자 삭제" on public.lecture_offline_chats
  for delete to authenticated
  using ((select private.owns_lecture(lecture_id)) or (select private.is_admin()));

create trigger lecture_offline_chats_touch
  before insert or update on public.lecture_offline_chats
  for each row execute function private.touch_updated_at();

revoke execute on function private.prepare_material() from public, anon, authenticated;
