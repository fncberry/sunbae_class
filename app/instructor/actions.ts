"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import type { Database } from "@/lib/database.types";
import { createServerSupabase } from "@/lib/supabase/server";
import { createServiceSupabase } from "@/lib/supabase/service";
import { MATERIAL_BUCKET, countPdfPages, materialPath } from "@/lib/materials";
import { PROOF_BUCKET, clean, normalizeCourseCode, parseProofPath } from "@/lib/verification";

type SupabaseServer = Awaited<ReturnType<typeof createServerSupabase>>;

async function signedInUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/instructor");
  if (!user.onboarded) redirect("/onboarding?next=/instructor");
  return user;
}

/** 내 강사 프로필 id. 없으면 만든다(이름·학과·학번은 DB 트리거가 프로필에서 채운다). */
async function ensureInstructorId(sb: SupabaseServer, userId: string): Promise<string | null> {
  const found = await sb.from("instructors").select("id").eq("user_id", userId).maybeSingle();
  if (found.data) return found.data.id;
  // name·major는 트리거가 채우고 클라이언트에는 쓰기 권한도 없으므로 보내지 않는다 (생성 타입은 트리거를 모른다)
  const created = await sb
    .from("instructors")
    .insert({ user_id: userId } as Database["public"]["Tables"]["instructors"]["Insert"])
    .select("id")
    .single();
  if (created.error) {
    console.error("[instructor] create instructors", created.error.code, created.error.message);
    // 동시에 두 번 눌렀으면 이미 생겼을 수 있다
    const again = await sb.from("instructors").select("id").eq("user_id", userId).maybeSingle();
    return again.data?.id ?? null;
  }
  return created.data.id;
}

// ─── 성적 인증 신청 ───────────────────────────────────────

export type ApplyField = "course" | "code" | "name" | "professor" | "group" | "grade" | "semester" | "proof";
export type ApplyState =
  | { status: "idle" }
  | { status: "done"; at: number }
  | { status: "error"; message: string; field?: ApplyField; at: number };

/**
 * 캡처는 브라우저가 grade-proofs/{내 id}/{신청 id}.{확장자}에 먼저 올린다.
 * 여기서는 파일이 정말 올라갔는지 확인하고 신청을 저장한다.
 */
export async function submitVerification(_prev: ApplyState, formData: FormData): Promise<ApplyState> {
  const at = Date.now();
  const fail = (message: string, field?: ApplyField): ApplyState => ({ status: "error", message, field, at });
  const user = await signedInUser();

  const verificationId = clean(formData.get("verificationId"), 40);
  const path = clean(formData.get("proofPath"), 200);
  if (!parseProofPath(user.id, verificationId, path)) return fail("성적 캡처를 다시 올려 주세요.", "proof");

  const grade = clean(formData.get("grade"), 20);
  if (!grade) return fail("받은 성적을 적어 주세요. (예: A+)", "grade");
  const semester = clean(formData.get("semester"), 30);
  if (!semester) return fail("수강한 학기를 적어 주세요. (예: 2025-2학기)", "semester");

  const mode = formData.get("mode") === "request" ? "request" : "pick";
  let course: { course_id: string } | {
    requested_code: string;
    requested_name: string;
    requested_professor: string;
    requested_semester: string;
    requested_track: "major" | "liberal";
    requested_group: string;
    requested_department: string | null;
  };
  if (mode === "pick") {
    const courseId = clean(formData.get("courseId"), 40);
    if (!courseId) return fail("과목을 골라 주세요.", "course");
    course = { course_id: courseId };
  } else {
    const code = normalizeCourseCode(clean(formData.get("code"), 20));
    if (!code) return fail("학수번호를 확인해 주세요. (예: COSE213)", "code");
    const name = clean(formData.get("name"), 60);
    if (!name) return fail("과목명을 적어 주세요.", "name");
    const professor = clean(formData.get("professor"), 30).replace(/\s*교수(님)?$/, "");
    if (!professor) return fail("교수님 성함을 적어 주세요.", "professor");
    const track = formData.get("track") === "liberal" ? "liberal" : "major";
    const group = track === "liberal" ? "교양" : clean(formData.get("group"), 30);
    if (!group) return fail("단과대학을 골라 주세요.", "group");
    course = {
      requested_code: code,
      requested_name: name,
      requested_professor: professor,
      requested_semester: semester,
      requested_track: track,
      requested_group: group,
      requested_department: clean(formData.get("department"), 40) || null,
    };
  }

  const sb = await createServerSupabase();

  // 캡처가 실제로 올라갔는지 확인 (본인 폴더는 본인이 조회할 수 있다)
  const fileName = path.slice(path.indexOf("/") + 1);
  const listed = await sb.storage.from(PROOF_BUCKET).list(user.id, { search: fileName, limit: 1 });
  if (listed.error || !listed.data.some((f) => f.name === fileName)) {
    console.error("[instructor] proof missing", listed.error?.message);
    return fail("성적 캡처가 올라가지 않았어요. 파일을 다시 골라 주세요.", "proof");
  }

  const instructorId = await ensureInstructorId(sb, user.id);
  if (!instructorId) return fail("강사 프로필을 만들지 못했어요. 잠시 뒤에 다시 시도해 주세요.");

  const { error } = await sb.from("grade_verifications").insert({
    id: verificationId,
    instructor_id: instructorId,
    grade,
    semester_label: semester,
    proof_path: path,
    ...course,
  });
  if (error) {
    console.error("[instructor] insert grade_verifications", error.code, error.message);
    if (error.code === "23505") return fail("이 과목은 이미 확인을 기다리고 있어요. 결과가 나온 뒤에 다시 신청해 주세요.", "course");
    if (error.code === "P0001") return fail(error.message);
    if (error.code === "23503") return fail("과목을 다시 골라 주세요.", "course");
    if (error.code === "23514") return fail("입력한 값을 다시 확인해 주세요.");
    return fail("신청하지 못했어요. 잠시 뒤에 다시 시도해 주세요.");
  }

  refresh();
  return { status: "done", at };
}

// ─── 강의 초안·검수 요청 ──────────────────────────────────

export type LectureField = "course" | "title" | "price" | "summary" | "covers" | "offline" | "materials";
export type LectureState =
  | { status: "idle" }
  | { status: "saved"; at: number; message: string }
  | { status: "error"; message: string; field?: LectureField; at: number };

const PRICE_MIN = 1000;
const PRICE_MAX = 100000;
const OFFLINE_PRICE_MAX = 300000;
const OFFLINE_CAPACITY_MAX = 100;

function slugId(courseId: string) {
  const rand = crypto.getRandomValues(new Uint32Array(2));
  return `${courseId}-${Array.from(rand, (n) => n.toString(36)).join("").slice(0, 8)}`;
}

/**
 * 강의 초안 저장(새로 만들기·수정). intent=review면 저장한 뒤 검수를 요청한다(자료와 맛보기 자료가 있어야 한다).
 * 수정하면 상태는 초안으로 돌아간다(검수 중·반려였어도). 승인된 과목인지는 RLS가 한 번 더 막는다.
 */
export async function saveLecture(_prev: LectureState, formData: FormData): Promise<LectureState> {
  const at = Date.now();
  const fail = (message: string, field?: LectureField): LectureState => ({ status: "error", message, field, at });
  const user = await signedInUser();
  const review = formData.get("intent") === "review";

  const lectureId = clean(formData.get("lectureId"), 80) || null;
  const courseId = clean(formData.get("courseId"), 40);
  if (!lectureId && !courseId) return fail("과목을 골라 주세요.", "course");

  const title = clean(formData.get("title"), 80);
  if (title.length < 4 || title.length > 60) return fail("제목은 4~60자로 적어 주세요.", "title");

  const price = Number(String(formData.get("price") ?? "").replace(/[^0-9]/g, ""));
  if (!Number.isInteger(price) || price < PRICE_MIN || price > PRICE_MAX) {
    return fail(`가격은 ${PRICE_MIN.toLocaleString()}원에서 ${PRICE_MAX.toLocaleString()}원 사이로 정해 주세요.`, "price");
  }

  const summary = String(formData.get("summary") ?? "").trim().slice(0, 400);
  const covers = String(formData.get("covers") ?? "")
    .split("\n")
    .map((l) => l.replace(/^[-•·\s]+/, "").trim())
    .filter(Boolean);
  if (covers.length > 8 || covers.some((c) => c.length > 80)) return fail("다루는 내용은 8줄까지, 한 줄에 80자까지 적어 주세요.", "covers");

  // 자료 + 오프라인 (DB: study_group_price·study_group_capacity)
  let offline: { price: number; capacity: number } | null = null;
  if (formData.get("offline") === "on") {
    const offlinePrice = Number(String(formData.get("offlinePrice") ?? "").replace(/[^0-9]/g, ""));
    const capacity = Number(String(formData.get("offlineCapacity") ?? "").replace(/[^0-9]/g, ""));
    if (!Number.isInteger(offlinePrice) || offlinePrice <= price || offlinePrice > OFFLINE_PRICE_MAX) {
      return fail(`자료 + 오프라인 가격은 자료 가격보다 높고 ${OFFLINE_PRICE_MAX.toLocaleString()}원 이하로 정해 주세요.`, "offline");
    }
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > OFFLINE_CAPACITY_MAX) {
      return fail(`정원은 1~${OFFLINE_CAPACITY_MAX}명으로 정해 주세요.`, "offline");
    }
    offline = { price: offlinePrice, capacity };
  }

  if (review) {
    if (summary.length < 10) return fail("검수를 요청하려면 소개를 10자 이상 적어 주세요.", "summary");
    if (covers.length === 0) return fail("검수를 요청하려면 다루는 내용을 한 줄 이상 적어 주세요.", "covers");
  }

  const sb = await createServerSupabase();
  const instructor = await sb.from("instructors").select("id").eq("user_id", user.id).maybeSingle();
  if (!instructor.data) return fail("성적 인증을 먼저 신청해 주세요.");

  let id = lectureId;
  if (id) {
    const { data, error } = await sb
      .from("lectures")
      .update({
        title,
        summary,
        price,
        covers,
        study_group_price: offline?.price ?? null,
        study_group_capacity: offline?.capacity ?? null,
        status: "draft",
      })
      .eq("id", id)
      .eq("instructor_id", instructor.data.id)
      .select("id")
      .maybeSingle();
    if (error || !data) {
      console.error("[instructor] update lecture", error?.code, error?.message);
      return fail("저장하지 못했어요. 판매 중인 강의는 여기서 고칠 수 없어요.");
    }
  } else {
    id = slugId(courseId);
    const { error } = await sb.from("lectures").insert({
      id,
      course_id: courseId,
      instructor_id: instructor.data.id,
      title,
      summary,
      price,
      covers,
      study_group_price: offline?.price ?? null,
      study_group_capacity: offline?.capacity ?? null,
      status: "draft",
    });
    if (error) {
      console.error("[instructor] insert lecture", error.code, error.message);
      if (error.code === "42501") return fail("성적 인증이 승인된 과목에만 강의를 올릴 수 있어요.", "course");
      return fail("저장하지 못했어요. 잠시 뒤에 다시 시도해 주세요.");
    }
  }

  // 결제 후 환불이 없어서, 검수 전에 자료와 맛보기 자료가 꼭 있어야 한다
  if (review) {
    const { data: materials, error } = await sb.from("lecture_materials").select("is_preview").eq("lecture_id", id);
    if (error) {
      console.error("[instructor] count materials", error.code, error.message);
      return fail("초안은 저장했는데 자료를 확인하지 못했어요. 다시 눌러 주세요.");
    }
    if (materials.length === 0) return fail("초안은 저장했어요. 검수를 요청하려면 자료를 하나 이상 올려 주세요.", "materials");
    if (!materials.some((m) => m.is_preview)) {
      return fail("초안은 저장했어요. 검수를 요청하려면 맛보기 자료를 하나 정해 주세요.", "materials");
    }
  }

  if (review) {
    const { error } = await sb.from("lectures").update({ status: "reviewing" }).eq("id", id);
    if (error) {
      console.error("[instructor] request review", error.code, error.message);
      return fail("초안은 저장했는데 검수 요청은 못 보냈어요. 다시 눌러 주세요.");
    }
  }

  refresh();
  if (!lectureId) redirect(`/instructor/lectures/${id}?saved=${review ? "review" : "draft"}`);
  return { status: "saved", at, message: review ? "검수를 요청했어요. 보통 1~2일 걸려요." : "초안을 저장했어요." };
}

// ─── 정산 계좌 ────────────────────────────────────────────

export type AccountField = "bank" | "accountNumber" | "holder";
export type AccountState =
  | { status: "idle" }
  | { status: "saved"; at: number }
  | { status: "error"; at: number; message: string; field?: AccountField };

/** 정산 받을 계좌 등록·수정. 본인 강사 프로필에만 저장된다(RLS) */
export async function savePayoutAccount(_prev: AccountState, formData: FormData): Promise<AccountState> {
  const at = Date.now();
  const fail = (message: string, field?: AccountField): AccountState => ({ status: "error", at, message, field });
  const user = await signedInUser();

  const bank = clean(formData.get("bank"), 30);
  const accountNumber = clean(formData.get("accountNumber"), 40).replace(/\s/g, "");
  const holder = clean(formData.get("holder"), 30);
  if (!bank) return fail("은행을 적어 주세요.", "bank");
  if (!/^[0-9][0-9-]{4,28}[0-9]$/.test(accountNumber)) return fail("계좌번호는 숫자와 -만 적어 주세요.", "accountNumber");
  if (!holder) return fail("예금주를 적어 주세요.", "holder");

  const sb = await createServerSupabase();
  const found = await sb.from("instructors").select("id").eq("user_id", user.id).maybeSingle();
  if (!found.data) return fail("성적 인증을 먼저 신청해 주세요.");
  const instructorId = found.data.id;

  const existing = await sb.from("instructor_payout_accounts").select("instructor_id").eq("instructor_id", instructorId).maybeSingle();
  const { error } = existing.data
    ? await sb.from("instructor_payout_accounts").update({ bank, account_number: accountNumber, holder }).eq("instructor_id", instructorId)
    : await sb.from("instructor_payout_accounts").insert({ instructor_id: instructorId, bank, account_number: accountNumber, holder });
  if (error) {
    console.error("[instructor] payout account", error.code, error.message);
    return fail("저장하지 못했어요. 다시 시도해 주세요.");
  }
  refresh();
  return { status: "saved", at };
}

// ─── 강의 자료 (PDF) ──────────────────────────────────────

export type MaterialState = { status: "idle" } | { status: "done"; at: number } | { status: "error"; at: number; message: string };

const MATERIAL_ERRORS: Record<string, string> = {
  file_required: "PDF를 먼저 올려 주세요.",
  too_many_materials: "자료는 강의마다 20개까지 올릴 수 있어요.",
};

/**
 * 자료 등록: 브라우저가 lecture-materials/{강의}/{id}.pdf에 먼저 올리고 그 id로 부른다.
 * 등록한 뒤 서버가 PDF를 열어 쪽수를 센다. 열리지 않는 파일(암호·손상)이면 지운다.
 */
export async function addMaterial(_prev: MaterialState, formData: FormData): Promise<MaterialState> {
  const at = Date.now();
  const fail = (message: string): MaterialState => ({ status: "error", at, message });
  await signedInUser();

  const lectureId = clean(formData.get("lectureId"), 80);
  const id = clean(formData.get("id"), 40);
  const title = clean(formData.get("title"), 80);
  const preview = formData.get("preview") === "on";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return fail("파일을 다시 골라 주세요.");
  if (!title || title.length > 60) return fail("자료 이름을 60자 이내로 적어 주세요.");

  const sb = await createServerSupabase();
  const { count } = await sb.from("lecture_materials").select("id", { count: "exact", head: true }).eq("lecture_id", lectureId);
  const { error } = await sb
    .from("lecture_materials")
    .insert({ id, lecture_id: lectureId, title, is_preview: preview, position: count ?? 0 } as Database["public"]["Tables"]["lecture_materials"]["Insert"]);
  if (error) {
    const known = error.hint ? MATERIAL_ERRORS[error.hint] : undefined;
    if (!known) console.error("[instructor] add material", error.code, error.message);
    await sb.storage.from(MATERIAL_BUCKET).remove([materialPath(lectureId, id)]);
    return fail(known ?? "자료를 등록하지 못했어요. 판매 중인 강의에는 자료를 더할 수 없어요.");
  }

  // 쪽수는 클라이언트가 못 쓰는 칸이라 서버 키로 채운다
  const service = createServiceSupabase();
  if (service) {
    const file = await service.storage.from(MATERIAL_BUCKET).download(materialPath(lectureId, id));
    const pages = file.error ? null : await countPdfPages(await file.data.arrayBuffer());
    if (pages === null) {
      await sb.from("lecture_materials").delete().eq("id", id);
      await sb.storage.from(MATERIAL_BUCKET).remove([materialPath(lectureId, id)]);
      return fail("PDF를 열 수 없어요. 암호가 없는 PDF로 다시 올려 주세요.");
    }
    const updated = await service.from("lecture_materials").update({ page_count: pages }).eq("id", id);
    if (updated.error) console.error("[instructor] page count", updated.error.message);
  }

  refresh();
  return { status: "done", at };
}

/** 자료 지우기 (판매 전에만). 파일을 먼저 지우고 목록에서 뺀다 */
export async function deleteMaterial(_prev: MaterialState, formData: FormData): Promise<MaterialState> {
  const at = Date.now();
  await signedInUser();
  const id = clean(formData.get("id"), 40);
  const sb = await createServerSupabase();
  const found = await sb.from("lecture_materials").select("lecture_id").eq("id", id).maybeSingle();
  if (!found.data) return { status: "error", at, message: "자료를 찾지 못했어요." };

  const removed = await sb.storage.from(MATERIAL_BUCKET).remove([materialPath(found.data.lecture_id, id)]);
  const { data, error } = await sb.from("lecture_materials").delete().eq("id", id).select("id");
  if (removed.error || error || data.length === 0) {
    console.error("[instructor] delete material", removed.error?.message, error?.message);
    return { status: "error", at, message: "지우지 못했어요. 판매 중인 강의의 자료는 지울 수 없어요." };
  }
  refresh();
  return { status: "done", at };
}

/** 맛보기 켜고 끄기 */
export async function setMaterialPreview(formData: FormData): Promise<void> {
  await signedInUser();
  const id = clean(formData.get("id"), 40);
  const preview = formData.get("preview") === "true";
  const sb = await createServerSupabase();
  const { error } = await sb.from("lecture_materials").update({ is_preview: preview }).eq("id", id);
  if (error) console.error("[instructor] material preview", error.code, error.message);
  refresh();
}

// ─── 오프라인 수업 오픈채팅 ───────────────────────────────

export type ChatState = { status: "idle" } | { status: "saved"; at: number } | { status: "error"; at: number; message: string };

const OPEN_CHAT = /^https:\/\/open\.kakao\.com\/[A-Za-z0-9/_-]+$/;

/** 오픈채팅 링크 저장. 비우면 지운다. 판매 중에도 강의 주인이 바꿀 수 있다 */
export async function saveOfflineChat(_prev: ChatState, formData: FormData): Promise<ChatState> {
  const at = Date.now();
  await signedInUser();
  const lectureId = clean(formData.get("lectureId"), 80);
  const url = clean(formData.get("url"), 200);
  const sb = await createServerSupabase();

  if (!url) {
    const { error } = await sb.from("lecture_offline_chats").delete().eq("lecture_id", lectureId);
    if (error) console.error("[instructor] delete chat", error.code, error.message);
    refresh();
    return { status: "saved", at };
  }
  if (!OPEN_CHAT.test(url)) return { status: "error", at, message: "카카오톡 오픈채팅 링크(https://open.kakao.com/…)를 넣어 주세요." };

  const existing = await sb.from("lecture_offline_chats").select("lecture_id").eq("lecture_id", lectureId).maybeSingle();
  const { error } = existing.data
    ? await sb.from("lecture_offline_chats").update({ url }).eq("lecture_id", lectureId)
    : await sb.from("lecture_offline_chats").insert({ lecture_id: lectureId, url });
  if (error) {
    console.error("[instructor] save chat", error.code, error.message);
    return { status: "error", at, message: "저장하지 못했어요. 내 강의에만 링크를 걸 수 있어요." };
  }
  refresh();
  return { status: "saved", at };
}
