"use client";

import { useActionState } from "react";
import { saveOfflineChat, type ChatState } from "./actions";

/** 오프라인 수업 오픈채팅 링크. 강의 주인·운영자만 쓴다. 자료 + 오프라인 수강생에게만 보인다 */
export function OfflineChatForm({ lectureId, url }: { lectureId: string; url: string | null }) {
  const [state, action, pending] = useActionState<ChatState, FormData>(saveOfflineChat, { status: "idle" });

  return (
    <form action={action} className="max-w-2xl">
      <input type="hidden" name="lectureId" value={lectureId} />
      <label className="block text-sm">
        <span className="font-medium">오픈채팅방 링크</span>
        <input
          type="url"
          name="url"
          defaultValue={url ?? ""}
          placeholder="https://open.kakao.com/o/…"
          autoComplete="off"
          aria-invalid={state.status === "error"}
          className="mt-2 h-11 w-full rounded-ui border border-ink-faint bg-paper px-3 text-[15px] placeholder:text-ink-faint focus:border-ink aria-[invalid=true]:border-pen"
        />
        <span className="mt-2 block text-ink-faint">자료 + 오프라인으로 산 사람에게만 보여요. 일정과 장소는 여기서 정해요.</span>
      </label>
      <div className="mt-3 flex items-center gap-3 text-sm">
        <button type="submit" disabled={pending} className="rounded-ui bg-ink px-4 py-2 font-semibold text-paper hover:bg-ink/85 disabled:opacity-60">
          저장
        </button>
        <p role="status" aria-live="polite" className={state.status === "error" ? "text-pen" : "text-ink-soft"}>
          {state.status === "saved" ? "저장했어요." : state.status === "error" ? state.message : ""}
        </p>
      </div>
    </form>
  );
}
