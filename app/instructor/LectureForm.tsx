"use client";

import { useActionState, useState, useTransition } from "react";
import { saveLecture, type LectureField, type LectureState } from "./actions";

const fieldClass =
  "rounded-ui border border-ink-faint bg-paper px-3 text-[15px] placeholder:text-ink-faint focus:border-ink aria-[invalid=true]:border-pen";
const inputClass = `mt-2 w-full ${fieldClass}`;

export type LectureFormValues = {
  id: string;
  title: string;
  summary: string;
  price: number;
  covers: string[];
  /** 자료 + 오프라인 (DB: study_group_*) */
  offline: { price: number; capacity: number } | null;
};

export function LectureForm({
  courses,
  lecture,
  courseLabel,
  notice,
}: {
  /** 새로 만들 때 고를 수 있는 과목 (승인된 과목) */
  courses: { id: string; label: string }[];
  lecture?: LectureFormValues;
  /** 수정할 때 보여줄 과목 이름 (과목은 바꿀 수 없다) */
  courseLabel?: string;
  /** 새로 만든 직후 등 페이지가 알려줄 문구 */
  notice?: string;
}) {
  const [state, action, pending] = useActionState<LectureState, FormData>(saveLecture, { status: "idle" });
  const error = state.status === "error" ? state : null;
  const invalid = (f: LectureField) => (error?.field === f ? true : undefined);
  const [offline, setOffline] = useState(lecture?.offline !== null && lecture?.offline !== undefined);

  const [, startTransition] = useTransition();
  // <form action>은 저장 뒤 입력값을 기본값으로 되돌리므로, 직접 보내서 실패해도 적은 내용이 남게 한다
  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const formData = new FormData(e.currentTarget, submitter);
    startTransition(() => action(formData));
  }

  const message = error?.message ?? (state.status === "saved" ? state.message : notice);

  return (
    <form onSubmit={onSubmit} className="max-w-3xl space-y-7">
      {lecture && <input type="hidden" name="lectureId" value={lecture.id} />}

      <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_160px]">
        {lecture ? (
          <div className="text-sm">
            <span className="font-medium">과목</span>
            <p className="mt-2 flex h-11 items-center text-[15px]">{courseLabel}</p>
          </div>
        ) : (
          <label className="block text-sm">
            <span className="font-medium">과목</span>
            <select name="courseId" required defaultValue={courses[0]?.id} aria-invalid={invalid("course")} className={`${inputClass} h-11`}>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="block text-sm">
          <span className="font-medium">자료 가격 (원)</span>
          <input
            name="price"
            required
            inputMode="numeric"
            defaultValue={lecture?.price ?? 5900}
            aria-invalid={invalid("price")}
            className={`${inputClass} h-11`}
          />
        </label>
      </div>

      <label className="block text-sm">
        <span className="font-medium">강의 제목</span>
        <input
          name="title"
          required
          minLength={4}
          maxLength={60}
          defaultValue={lecture?.title}
          placeholder="자료구조 기말 정리, 트리와 그래프"
          aria-invalid={invalid("title")}
          className={`${inputClass} h-11`}
        />
      </label>

      <label className="block text-sm">
        <span className="font-medium">소개</span>
        <textarea
          name="summary"
          rows={3}
          maxLength={400}
          defaultValue={lecture?.summary}
          placeholder="어떤 시험을 어떻게 준비하는 강의인지 두세 문장으로 적어 주세요."
          aria-invalid={invalid("summary")}
          className={`${inputClass} py-2.5 leading-relaxed`}
        />
      </label>

      <label className="block text-sm">
        <span className="font-medium">다루는 내용</span>
        <textarea
          name="covers"
          rows={4}
          defaultValue={lecture?.covers.join("\n")}
          placeholder={"AVL 회전을 그림 하나로 판별하는 법\n다익스트라 표 채우기에서 자주 틀리는 지점"}
          aria-invalid={invalid("covers")}
          aria-describedby="covers-help"
          className={`${inputClass} py-2.5 leading-relaxed`}
        />
        <span id="covers-help" className="mt-2 block text-ink-faint">
          한 줄에 하나씩, 8줄까지
        </span>
      </label>

      <fieldset className="rounded-ui border border-rule p-4" aria-invalid={invalid("offline")}>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" name="offline" checked={offline} onChange={(e) => setOffline(e.target.checked)} className="size-4 accent-ink" />
          오프라인 수업도 열기
        </label>
        <p className="mt-1 pl-6 text-sm text-ink-faint">자료에 직접 만나는 수업을 더해 따로 팔아요. 일정은 오픈채팅방에서 수강생과 정해요.</p>
        {offline && (
          <div className="mt-4 grid gap-4 pl-6 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="font-medium">자료 + 오프라인 가격 (원)</span>
              <input
                name="offlinePrice"
                inputMode="numeric"
                defaultValue={lecture?.offline?.price ?? 19900}
                aria-invalid={invalid("offline")}
                className={`${inputClass} h-11`}
              />
            </label>
            <label className="block text-sm">
              <span className="font-medium">정원 (명)</span>
              <input
                name="offlineCapacity"
                inputMode="numeric"
                defaultValue={lecture?.offline?.capacity ?? 10}
                aria-invalid={invalid("offline")}
                className={`${inputClass} h-11`}
              />
            </label>
          </div>
        )}
      </fieldset>

      <p className="text-sm text-ink-soft">기출문제 원본이나 교수님 강의자료를 그대로 쓰면 공개되지 않아요.</p>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          name="intent"
          value="draft"
          disabled={pending}
          className="rounded-ui border border-ink-faint px-5 py-3 text-sm font-medium hover:border-ink disabled:opacity-60"
        >
          {lecture ? "초안 저장" : "초안 저장하고 자료 올리기"}
        </button>
        {lecture && (
          <button
            type="submit"
            name="intent"
            value="review"
            disabled={pending}
            className="rounded-ui bg-ink px-5 py-3 text-sm font-semibold text-paper hover:bg-ink/85 disabled:opacity-60"
          >
            저장하고 검수 요청
          </button>
        )}
        <p role="status" aria-live="polite" className={`text-sm ${error ? "text-pen" : "text-ink-soft"}`}>
          {pending ? "저장하는 중" : message}
        </p>
      </div>
    </form>
  );
}
