"use client";

import { useState } from "react";

/**
 * 자료 받기 링크. 학번을 찍은 사본 주소를 받아 브라우저가 직접 내려받고, 강의 자료 이름(한글)으로 저장한다.
 * 스크립트가 없으면 그냥 /api/materials/[id]로 이동해서 받는다.
 */
export function MaterialDownload({
  id,
  className,
  children,
}: {
  id: string;
  className?: string;
  children: React.ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const href = `/api/materials/${id}`;

  async function onClick(e: React.MouseEvent<HTMLAnchorElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${href}?format=json`, { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as { url?: string; filename?: string; redirect?: string; message?: string };
      if (data.redirect) {
        // 로그인·가입 마무리 뒤에는 지금 화면으로 돌아온다
        const next = new URL(data.redirect, location.origin);
        if (next.searchParams.has("next")) next.searchParams.set("next", location.pathname);
        location.href = next.toString();
        return;
      }
      if (!res.ok || !data.url) throw new Error(data.message ?? "자료를 받지 못했어요. 잠시 뒤에 다시 시도해 주세요.");

      const file = await fetch(data.url);
      if (!file.ok) throw new Error("자료를 받지 못했어요. 잠시 뒤에 다시 시도해 주세요.");
      const blobUrl = URL.createObjectURL(await file.blob());
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = data.filename ?? "material.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 30_000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "자료를 받지 못했어요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <a href={href} onClick={onClick} aria-busy={busy} className={className}>
        {busy ? "준비하는 중…" : children}
      </a>
      {error && (
        <span role="alert" className="text-sm text-pen">
          {error}
        </span>
      )}
    </span>
  );
}
