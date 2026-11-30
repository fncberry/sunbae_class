import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { FileDown, Lock } from "lucide-react";
import { OfflineChatForm } from "@/app/instructor/OfflineChatForm";
import { QuestionForm } from "@/components/QuestionForm";
import { QuestionList } from "@/components/QuestionList";
import { requireUser } from "@/lib/auth";
import { OPTION_LABEL, courseLabel } from "@/lib/format";
import { getClassroom, type ClassMaterial } from "@/lib/learning";
import { listLectureQuestions } from "@/lib/questions";
import { MaterialDownload } from "@/components/MaterialDownload";

export const metadata: Metadata = { title: "강의실 | 선배클래스", robots: { index: false } };

export default function ClassPage(props: PageProps<"/class/[lectureId]">) {
  // 사람마다 다른 화면(받을 수 있는 자료, 오픈채팅, 질문)이라 전부 요청 시점에 그린다
  return (
    <Suspense fallback={<div className="mx-auto min-h-[60vh] max-w-4xl px-6 pt-8" aria-busy="true" />}>
      <ClassContent params={props.params} />
    </Suspense>
  );
}

async function ClassContent({ params }: { params: PageProps<"/class/[lectureId]">["params"] }) {
  const { lectureId } = await params;
  const user = await requireUser(`/class/${lectureId}`);
  const lecture = await getClassroom(user, lectureId);
  if (!lecture) notFound();

  const full = lecture.access === "full";
  const canManage = lecture.owner || user.role === "admin";
  const buyHref = `/lectures/${lecture.id}#purchase`;
  // 질문은 수강생·강의 주인·운영자만 본다
  const canSeeQuestions = lecture.option !== null || canManage;
  const questions = canSeeQuestions ? await listLectureQuestions(user, lecture.id) : [];

  return (
    <div className="mx-auto max-w-4xl px-6 pb-24 pt-8">
      <Link href={`/lectures/${lecture.id}`} className="text-sm text-ink-soft underline-offset-4 hover:underline">
        강의 소개로
      </Link>
      <h1 className="mt-4 font-serif text-[30px] font-bold leading-[1.3]">{lecture.title}</h1>
      <p className="mt-2 text-sm text-ink-soft">
        {lecture.instructorName} 선배, {courseLabel(lecture.course)}
        {lecture.option && <span className="text-ink-faint"> · {OPTION_LABEL[lecture.option]}</span>}
      </p>

      <section className="mt-10">
        <h2 className="font-serif text-xl font-bold">자료</h2>
        {lecture.materials.length === 0 ? (
          <p className="mt-3 text-ink-soft">아직 올라온 자료가 없어요.</p>
        ) : (
          <ul className="mt-4 border-t border-ink">
            {lecture.materials.map((m) => (
              <MaterialRow key={m.id} material={m} open={full || m.preview} />
            ))}
          </ul>
        )}
        {!full && (
          <p className="mt-4 text-sm text-ink-soft">
            맛보기 자료만 받을 수 있어요.{" "}
            <Link href={buyHref} className="font-medium text-ink underline underline-offset-4">
              구매 방식 고르기
            </Link>
          </p>
        )}
        {full && <p className="mt-4 text-sm text-ink-soft">받을 때마다 내 학번이 찍혀요. 다른 사람과 나누면 안 돼요.</p>}
      </section>

      {lecture.hasOffline && (lecture.option !== null || canManage) && (
        <section className="mt-14">
          <h2 className="font-serif text-xl font-bold">오프라인 수업</h2>
          {canManage ? (
            <div className="mt-4">
              <OfflineChatForm lectureId={lecture.id} url={lecture.offlineChatUrl} />
            </div>
          ) : lecture.option === "study" ? (
            lecture.offlineChatUrl ? (
              <>
                <p className="mt-3 leading-relaxed">일정과 장소는 오픈채팅방에서 선배와 함께 정해요.</p>
                <a
                  href={lecture.offlineChatUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-4 inline-block rounded-ui bg-ink px-5 py-3 text-sm font-semibold text-paper hover:bg-ink/85"
                >
                  오픈채팅방 들어가기
                </a>
              </>
            ) : (
              <p className="mt-3 text-ink-soft">선배가 오픈채팅방을 곧 열어요. 열리면 여기에 링크가 보여요.</p>
            )
          ) : (
            <p className="mt-3 text-ink-soft">자료 + 오프라인으로 산 사람만 참여할 수 있어요.</p>
          )}
        </section>
      )}

      {canSeeQuestions && (
        <section id="questions" className="mt-14 scroll-mt-8">
          <h2 className="font-serif text-xl font-bold">
            선배에게 질문 {questions.length > 0 && <span className="text-ink-faint">{questions.length}</span>}
          </h2>
          {lecture.option !== null && (
            <div className="mt-4">
              <QuestionForm lectureId={lecture.id} />
            </div>
          )}
          <QuestionList questions={questions} canAnswer={canManage} />
        </section>
      )}
    </div>
  );
}

function MaterialRow({ material: m, open }: { material: ClassMaterial; open: boolean }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-rule py-4">
      <div className="min-w-0">
        <p className="font-medium">
          {m.title}
          {m.preview && <span className="ml-2 rounded-ui bg-wash px-1.5 py-0.5 text-xs font-medium">맛보기</span>}
        </p>
        <p className="mt-0.5 text-sm text-ink-faint">
          {m.pages ? `${m.pages}쪽` : "PDF"}
          {m.myDownloads > 0 && ` · ${m.myDownloads}번 받음`}
        </p>
      </div>
      {open ? (
        <MaterialDownload
          id={m.id}
          className="inline-flex items-center gap-1.5 rounded-ui border border-ink px-4 py-2 text-sm font-medium hover:bg-wash"
        >
          <FileDown size={15} aria-hidden />
          받기
        </MaterialDownload>
      ) : (
        <span className="inline-flex items-center gap-1.5 text-sm text-ink-faint">
          <Lock size={14} aria-hidden />
          구매하면 받을 수 있어요
        </span>
      )}
    </li>
  );
}
