// 수강생: 로그인한 사람 기준 수강권·강의실·주문. 사람마다 다르므로 캐시하지 않는다(요청 안에서만 React cache로 한 번).

import "server-only";
import { cache } from "react";
import type { CurrentUser } from "./auth";
import { toCourse, toMaterials } from "./data";
import type { Tables } from "./database.types";
import { createServerSupabase } from "./supabase/server";
import type { Course, Material } from "./types";

type PurchaseOption = Tables<"orders">["option"];

function fail(what: string, error: { message: string }): never {
  throw new Error(`${what} 조회 실패: ${error.message}`);
}

// ─── 강의 상세에서 보는 내 상태 ─────────────────────────────

export type ViewerAccess = {
  /** 살아 있는 수강권 */
  enrollment: { option: PurchaseOption } | null;
  /** 내가 올린 강의 */
  isOwner: boolean;
  myReview: { rating: number; body: string } | null;
};

export const getViewerAccess = cache(async (user: CurrentUser, lectureId: string): Promise<ViewerAccess> => {
  const sb = await createServerSupabase();
  const [enr, lec, rev] = await Promise.all([
    sb
      .from("enrollments")
      .select("option")
      .eq("user_id", user.id)
      .eq("lecture_id", lectureId)
      .is("revoked_at", null)
      .maybeSingle(),
    sb.from("lectures").select("instructor:instructors!inner(user_id)").eq("id", lectureId).maybeSingle(),
    sb.from("reviews").select("rating, body").eq("user_id", user.id).eq("lecture_id", lectureId).maybeSingle(),
  ]);
  if (enr.error) fail("수강권", enr.error);
  if (lec.error) fail("강의 주인", lec.error);
  if (rev.error) fail("내 후기", rev.error);

  const owner = (lec.data?.instructor as { user_id: string | null } | null)?.user_id ?? null;
  return {
    enrollment: enr.data ? { option: enr.data.option } : null,
    isOwner: owner !== null && owner === user.id,
    myReview: rev.data,
  };
});

// ─── 강의실 ───────────────────────────────────────────────

export type ClassMaterial = Material & {
  /** 내가 받은 횟수 */
  myDownloads: number;
};

export type Classroom = {
  id: string;
  title: string;
  course: Course;
  instructorName: string;
  /** 수강생·강의 주인·운영자는 전체, 그 밖에는 맛보기만 */
  access: "full" | "preview";
  /** 살아 있는 수강권의 구매 방식 */
  option: PurchaseOption | null;
  /** 내가 올린 강의 (질문에 답하고 오픈채팅 링크를 관리함) */
  owner: boolean;
  /** 자료 + 오프라인 강의인지 */
  hasOffline: boolean;
  /** 오픈채팅 링크. 자료+오프라인 수강생·강의 주인·운영자에게만 보인다(RLS) */
  offlineChatUrl: string | null;
  materials: ClassMaterial[];
};

type ClassRow = Pick<Tables<"lectures">, "id" | "title" | "study_group_price"> & {
  course: Tables<"courses">;
  instructor: { name: string; user_id: string | null };
  materials: Pick<Tables<"lecture_materials">, "id" | "position" | "title" | "page_count" | "is_preview" | "created_at">[];
};

/**
 * 강의실 데이터. 강의가 보이지 않으면 null(판매 중이 아니고, 수강생·주인·운영자도 아님).
 * 판매를 멈춘 강의도 수강권이 있으면 RLS가 보여준다.
 */
export async function getClassroom(user: CurrentUser, lectureId: string): Promise<Classroom | null> {
  const sb = await createServerSupabase();
  const { data, error } = await sb
    .from("lectures")
    .select(
      "id, title, study_group_price, course:courses!inner(*), instructor:instructors!inner(name, user_id), materials:lecture_materials(id, position, title, page_count, is_preview, created_at)",
    )
    .eq("id", lectureId)
    .overrideTypes<ClassRow[], { merge: false }>();
  if (error) fail(`강의 ${lectureId}`, error);
  const row = data[0];
  if (!row) return null;

  const access = await getViewerAccess(user, lectureId);
  const owner = row.instructor.user_id === user.id;
  const full = access.enrollment !== null || owner || user.role === "admin";
  const materials = toMaterials(row.materials);

  const [chat, downloads] = await Promise.all([
    sb.from("lecture_offline_chats").select("url").eq("lecture_id", lectureId).maybeSingle(),
    materials.length > 0
      ? sb.from("material_downloads").select("material_id").eq("user_id", user.id).in("material_id", materials.map((m) => m.id))
      : Promise.resolve({ data: [] as { material_id: string }[], error: null }),
  ]);
  if (chat.error) fail("오픈채팅 링크", chat.error);
  if (downloads.error) fail("받은 기록", downloads.error);

  const counts = new Map<string, number>();
  for (const d of downloads.data ?? []) counts.set(d.material_id, (counts.get(d.material_id) ?? 0) + 1);

  return {
    id: row.id,
    title: row.title,
    course: toCourse(row.course),
    instructorName: row.instructor.name,
    access: full ? "full" : "preview",
    option: access.enrollment?.option ?? null,
    owner,
    hasOffline: row.study_group_price !== null,
    offlineChatUrl: chat.data?.url ?? null,
    materials: materials.map((m) => ({ ...m, myDownloads: counts.get(m.id) ?? 0 })),
  };
}

// ─── 내 강의 (/my) ─────────────────────────────────────────

export type MyEnrollment = {
  lectureId: string;
  title: string;
  course: Course;
  option: PurchaseOption;
  since: string;
  materialCount: number;
};

export type MyOrder = {
  id: string;
  lectureId: string;
  /** 판매가 끝나 볼 수 없는 강의면 null */
  title: string | null;
  option: PurchaseOption;
  amount: number;
  status: Tables<"orders">["status"];
  createdAt: string;
};

type EnrollmentRow = Pick<Tables<"enrollments">, "lecture_id" | "option" | "created_at"> & {
  lecture: (Pick<Tables<"lectures">, "id" | "title"> & { course: Tables<"courses">; materials: { id: string }[] }) | null;
};

export async function listMyEnrollments(user: CurrentUser): Promise<MyEnrollment[]> {
  const sb = await createServerSupabase();
  const { data, error } = await sb
    .from("enrollments")
    .select("lecture_id, option, created_at, lecture:lectures(id, title, course:courses!inner(*), materials:lecture_materials(id))")
    .eq("user_id", user.id)
    .is("revoked_at", null)
    .order("created_at", { ascending: false })
    .overrideTypes<EnrollmentRow[], { merge: false }>();
  if (error) fail("내 수강권", error);

  return data.flatMap((r) =>
    r.lecture
      ? [
          {
            lectureId: r.lecture.id,
            title: r.lecture.title,
            course: toCourse(r.lecture.course),
            option: r.option,
            since: r.created_at,
            materialCount: r.lecture.materials.length,
          },
        ]
      : [],
  );
}

type OrderRow = Pick<Tables<"orders">, "id" | "lecture_id" | "option" | "amount" | "status" | "created_at"> & {
  lecture: { title: string } | null;
};

const ORDER_SELECT = "id, lecture_id, option, amount, status, created_at, lecture:lectures(title)";

function toMyOrder(r: OrderRow): MyOrder {
  return {
    id: r.id,
    lectureId: r.lecture_id,
    title: r.lecture?.title ?? null,
    option: r.option,
    amount: r.amount,
    status: r.status,
    createdAt: r.created_at,
  };
}

export async function listMyOrders(user: CurrentUser): Promise<MyOrder[]> {
  const sb = await createServerSupabase();
  const { data, error } = await sb
    .from("orders")
    .select(ORDER_SELECT)
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(50)
    .overrideTypes<OrderRow[], { merge: false }>();
  if (error) fail("결제 내역", error);
  return data.map(toMyOrder);
}

/** 내 주문 하나. 남의 주문이면 RLS 때문에 null */
export async function getMyOrder(user: CurrentUser, orderId: string): Promise<MyOrder | null> {
  // uuid가 아니면 DB까지 가지 않는다
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId)) return null;
  const sb = await createServerSupabase();
  const { data, error } = await sb
    .from("orders")
    .select(ORDER_SELECT)
    .eq("id", orderId)
    .eq("user_id", user.id)
    .overrideTypes<OrderRow[], { merge: false }>();
  if (error) fail(`주문 ${orderId}`, error);
  return data[0] ? toMyOrder(data[0]) : null;
}
