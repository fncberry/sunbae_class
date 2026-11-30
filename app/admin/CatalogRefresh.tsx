"use client";

import { useActionState } from "react";
import { refreshCatalog, type RefreshState } from "./actions";

/** 공개 목록 캐시 비우기. DB를 SQL로 직접 고친 뒤에 누른다 */
export function CatalogRefresh() {
  const [state, action, pending] = useActionState<RefreshState>(refreshCatalog, { status: "idle" });

  return (
    <form action={action} className="text-sm">
      <button
        type="submit"
        disabled={pending}
        title="DB를 직접 고쳤을 때 공개 화면에 바로 반영해요"
        className="rounded-ui border border-ink-faint px-3 py-1.5 text-ink-soft hover:border-ink hover:text-ink disabled:opacity-60"
      >
        {pending ? "새로고침하는 중" : "목록 새로고침"}
      </button>
      {state.status === "done" && <span className="ml-2 text-ink-soft md:mt-1 md:ml-0 md:block">반영했어요</span>}
      {state.status === "error" && <span className="ml-2 text-pen md:mt-1 md:ml-0 md:block">운영자만 할 수 있어요</span>}
    </form>
  );
}
