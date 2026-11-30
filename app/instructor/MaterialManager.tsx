"use client";

import { useActionState, useState, useTransition } from "react";
import { FileUp } from "lucide-react";
import { MATERIAL_MAX_BYTES } from "@/lib/format";
import { browserSupabase } from "@/lib/supabase/browser";
import type { Material } from "@/lib/types";
import { addMaterial, deleteMaterial, setMaterialPreview, type MaterialState } from "./actions";
import { MaterialDownload } from "@/components/MaterialDownload";

const BUCKET = "lecture-materials";

/** 강의 자료(PDF) 올리기·지우기·맛보기 지정. 판매 전(초안·검수 중·반려)에만 쓸 수 있다 */
export function MaterialManager({ lectureId, materials }: { lectureId: string; materials: Material[] }) {
  const [state, action, saving] = useActionState<MaterialState, FormData>(addMaterial, { status: "idle" });
  const [uploading, startUpload] = useTransition();
  const [clientError, setClientError] = useState<string | null>(null);
  const busy = uploading || saving;
  const error = clientError ?? (state.status === "error" ? state.message : null);

  // 파일은 브라우저가 Storage에 바로 올리고(서버 액션은 본문 크기 제한이 있다), 등록만 서버 액션으로 한다
  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setClientError(null);
    const form = e.currentTarget;
    const data = new FormData(form);
    const file = data.get("file");
    if (!(file instanceof File) || file.size === 0) return setClientError("PDF 파일을 골라 주세요.");
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) return setClientError("PDF 파일만 올릴 수 있어요.");
    if (file.size > MATERIAL_MAX_BYTES) return setClientError("PDF 하나는 10MB까지 올릴 수 있어요. 용량을 줄여 주세요.");
    if (!String(data.get("title") ?? "").trim()) return setClientError("자료 이름을 적어 주세요.");

    const id = crypto.randomUUID();
    startUpload(async () => {
      const { error: uploadError } = await browserSupabase()
        .storage.from(BUCKET)
        .upload(`${lectureId}/${id}.pdf`, file, { contentType: "application/pdf", upsert: false });
      if (uploadError) {
        setClientError("파일을 올리지 못했어요. 판매 중인 강의에는 자료를 더할 수 없어요.");
        return;
      }
      data.delete("file");
      data.set("id", id);
      action(data);
      form.reset();
    });
  }

  return (
    <div className="max-w-3xl">
      {materials.length === 0 ? (
        <p className="text-sm text-ink-soft">아직 올린 자료가 없어요.</p>
      ) : (
        <ul className="border-t border-ink">
          {materials.map((m) => (
            <MaterialItem key={m.id} material={m} />
          ))}
        </ul>
      )}

      <form onSubmit={onSubmit} className="mt-6 rounded-ui border border-rule p-4">
        <input type="hidden" name="lectureId" value={lectureId} />
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <label className="block text-sm">
            <span className="font-medium">자료 이름</span>
            <input
              name="title"
              maxLength={60}
              placeholder="1장. 트리 회전 정리"
              autoComplete="off"
              className="mt-2 h-11 w-full rounded-ui border border-ink-faint bg-paper px-3 text-[15px] placeholder:text-ink-faint focus:border-ink"
            />
          </label>
          <label className="block text-sm">
            <span className="font-medium">PDF 파일 (10MB까지)</span>
            <input name="file" type="file" accept="application/pdf,.pdf" className="mt-2 block w-full text-sm file:mr-3 file:rounded-ui file:border file:border-ink-faint file:bg-paper file:px-3 file:py-2" />
          </label>
        </div>
        <label className="mt-4 flex items-center gap-2 text-sm">
          <input type="checkbox" name="preview" className="size-4 accent-ink" />
          맛보기로 공개 (로그인한 누구나 받을 수 있어요)
        </label>
        <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
          <button type="submit" disabled={busy} className="inline-flex items-center gap-1.5 rounded-ui bg-ink px-4 py-2 font-semibold text-paper hover:bg-ink/85 disabled:opacity-60">
            <FileUp size={15} aria-hidden />
            {uploading ? "올리는 중" : saving ? "확인하는 중" : "자료 올리기"}
          </button>
          <p role="status" aria-live="polite" className={error ? "text-pen" : "text-ink-soft"}>
            {error ?? (state.status === "done" ? "올렸어요." : "")}
          </p>
        </div>
      </form>
    </div>
  );
}

function MaterialItem({ material: m }: { material: Material }) {
  const [state, remove, removing] = useActionState<MaterialState, FormData>(deleteMaterial, { status: "idle" });

  return (
    <li className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-rule py-3">
      <div className="min-w-0">
        <p className="font-medium">
          {m.title}
          {m.preview && <span className="ml-2 rounded-ui bg-wash px-1.5 py-0.5 text-xs font-medium">맛보기</span>}
        </p>
        <p className="mt-0.5 text-sm text-ink-faint">{m.pages ? `${m.pages}쪽` : "PDF"}</p>
        {state.status === "error" && (
          <p role="alert" className="mt-1 text-sm text-pen">
            {state.message}
          </p>
        )}
      </div>
      <div className="flex items-center gap-2 text-sm">
        <MaterialDownload id={m.id} className="rounded-ui px-3 py-1.5 text-ink-soft underline underline-offset-4 hover:text-ink">
          열어 보기
        </MaterialDownload>
        <form action={setMaterialPreview}>
          <input type="hidden" name="id" value={m.id} />
          <input type="hidden" name="preview" value={m.preview ? "false" : "true"} />
          <button type="submit" className="rounded-ui border border-ink-faint px-3 py-1.5 hover:border-ink">
            {m.preview ? "맛보기 해제" : "맛보기로"}
          </button>
        </form>
        <form
          action={remove}
          onSubmit={(e) => {
            if (!window.confirm(`'${m.title}'을 지울까요?`)) e.preventDefault();
          }}
        >
          <input type="hidden" name="id" value={m.id} />
          <button type="submit" disabled={removing} className="rounded-ui border border-ink-faint px-3 py-1.5 hover:border-ink disabled:opacity-60">
            지우기
          </button>
        </form>
      </div>
    </li>
  );
}
