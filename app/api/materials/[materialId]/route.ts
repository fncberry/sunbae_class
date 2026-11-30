// 강의 자료 받기: 받을 수 있는 사람인지 확인 → 원본에 받는 사람 학번을 찍은 사본을 만들어 → 2분짜리 주소로 보낸다.
// 원본은 비공개라 수강생이 직접 받을 수 없다. 사본은 몇 분 뒤 지우고, 누가 언제 받았는지는 material_downloads에 남는다.
//
// 받을 수 있는 사람: 수강생, 강의 주인, 운영자. 맛보기 자료는 판매 중인 강의면 로그인한 누구나.
//
// ?format=json이면 주소·파일 이름을 JSON으로 준다. 화면(MaterialDownload)이 그 주소에서 직접 받아 한글 파일 이름으로 저장한다.
// (Storage의 download 이름은 한글이 퍼센트 인코딩된 채로 저장돼서)

import { getCurrentUser, onboardingPath } from "@/lib/auth";
import {
  COPY_BUCKET,
  COPY_KEEP_MINUTES,
  COPY_URL_SECONDS,
  MATERIAL_BUCKET,
  downloadName,
  materialPath,
  stampPdf,
} from "@/lib/materials";
import { createServiceSupabase } from "@/lib/supabase/service";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Service = NonNullable<ReturnType<typeof createServiceSupabase>>;

type Reply = {
  fail: (text: string, status: number) => Response;
  go: (location: string, status?: number) => Response;
  done: (url: string, filename: string) => Response;
};

function reply(json: boolean, origin: string): Reply {
  return json
    ? {
        fail: (text, status) => Response.json({ message: text }, { status }),
        go: (location) => Response.json({ redirect: location }, { status: 401 }),
        done: (url, filename) => Response.json({ url, filename }),
      }
    : {
        fail: (text, status) => new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8" } }),
        go: (location, status = 307) => Response.redirect(new URL(location, origin), status),
        done: (url) => Response.redirect(url, 303),
      };
}

/** 오래된 사본을 지운다. 실패해도 받기는 계속한다 */
async function cleanupCopies(sb: Service) {
  const before = new Date(Date.now() - COPY_KEEP_MINUTES * 60 * 1000).toISOString();
  const { data } = await sb
    .from("material_downloads")
    .select("id, copy_path")
    .not("copy_path", "is", null)
    .lt("downloaded_at", before)
    .limit(50);
  const rows = (data ?? []).filter((r): r is { id: number; copy_path: string } => r.copy_path !== null);
  if (rows.length === 0) return;
  const removed = await sb.storage.from(COPY_BUCKET).remove(rows.map((r) => r.copy_path));
  if (removed.error) {
    console.error("[materials] cleanup", removed.error.message);
    return;
  }
  await sb.from("material_downloads").update({ copy_path: null }).in("id", rows.map((r) => r.id));
}

export async function GET(req: Request, ctx: RouteContext<"/api/materials/[materialId]">) {
  const { materialId } = await ctx.params;
  const url = new URL(req.url);
  const r = reply(url.searchParams.get("format") === "json", url.origin);
  const message = r.fail;
  if (!UUID.test(materialId)) return message("없는 자료예요.", 404);

  const here = `/api/materials/${materialId}`;
  const user = await getCurrentUser();
  if (!user) return r.go(`/login?next=${encodeURIComponent(here)}`);
  if (!user.onboarded || !user.studentId) return r.go(onboardingPath(here));

  const sb = createServiceSupabase();
  if (!sb) return message("지금은 자료를 받을 수 없어요. 잠시 뒤에 다시 시도해 주세요.", 503);

  const { data: material, error } = await sb
    .from("lecture_materials")
    .select("id, lecture_id, title, is_preview, lecture:lectures!inner(status, instructor:instructors!inner(user_id))")
    .eq("id", materialId)
    .maybeSingle()
    .overrideTypes<{
      id: string;
      lecture_id: string;
      title: string;
      is_preview: boolean;
      lecture: { status: string; instructor: { user_id: string | null } };
    }>();
  if (error) {
    console.error("[materials] lookup", error.message);
    return message("자료를 찾지 못했어요. 잠시 뒤에 다시 시도해 주세요.", 500);
  }
  if (!material) return message("없는 자료예요.", 404);

  const owner = material.lecture.instructor.user_id === user.id;
  let allowed = user.role === "admin" || owner || (material.is_preview && material.lecture.status === "on_sale");
  if (!allowed) {
    const { data: enrollment } = await sb
      .from("enrollments")
      .select("id")
      .eq("user_id", user.id)
      .eq("lecture_id", material.lecture_id)
      .is("revoked_at", null)
      .maybeSingle();
    allowed = enrollment !== null;
  }
  if (!allowed) return message("구매한 사람만 받을 수 있어요.", 403);

  await cleanupCopies(sb);

  const original = await sb.storage.from(MATERIAL_BUCKET).download(materialPath(material.lecture_id, material.id));
  if (original.error) {
    console.error("[materials] download original", material.id, original.error.message);
    return message("자료 파일을 찾지 못했어요. 운영진에게 알려 주세요.", 500);
  }

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
  let stamped: Uint8Array;
  try {
    stamped = await stampPdf(await original.data.arrayBuffer(), user.studentId, `sunbae-class  ${user.studentId}  ${today}`);
  } catch (e) {
    console.error("[materials] stamp", material.id, e);
    return message("자료를 준비하지 못했어요. 운영진에게 알려 주세요.", 500);
  }

  const copyPath = `${user.id}/${material.id}-${Date.now()}.pdf`;
  const uploaded = await sb.storage.from(COPY_BUCKET).upload(copyPath, stamped, { contentType: "application/pdf" });
  if (uploaded.error) {
    console.error("[materials] upload copy", uploaded.error.message);
    return message("자료를 준비하지 못했어요. 잠시 뒤에 다시 시도해 주세요.", 500);
  }

  const logged = await sb.from("material_downloads").insert({ material_id: material.id, user_id: user.id, copy_path: copyPath });
  if (logged.error) console.error("[materials] log", logged.error.message);

  const signed = await sb.storage.from(COPY_BUCKET).createSignedUrl(copyPath, COPY_URL_SECONDS, { download: downloadName(material.title) });
  if (signed.error) {
    console.error("[materials] sign", signed.error.message);
    return message("자료를 준비하지 못했어요. 잠시 뒤에 다시 시도해 주세요.", 500);
  }
  return r.done(signed.data.signedUrl, downloadName(material.title));
}
