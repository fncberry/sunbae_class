import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { FileDown } from "lucide-react";
import { SyllabusRow } from "@/components/SyllabusRow";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { getLecture, listReviews } from "@/lib/data";
import { courseLabel, instructorMeta, koDate, materialsLabel, won } from "@/lib/format";
import { PurchaseFallback, PurchaseSlot, ReviewSlot } from "./ViewerSlots";
import { MaterialDownload } from "@/components/MaterialDownload";

// Netlify(OpenNext)에서는 빌드 때 generateStaticParams로 만들지 않은 주소가 500이 된다(새로 판매를 시작한 강의, 없는 주소 모두).
// 그래서 미리 만들지 않고, 주소(params)는 <Suspense> 안에서 읽는다. 데이터는 "use cache"(catalog)로 캐시돼 있다.
export default function LecturePage(props: PageProps<"/lectures/[lectureId]">) {
  return (
    <Suspense fallback={<div className="mx-auto min-h-[70vh] max-w-6xl px-6 pt-10" aria-busy="true" />}>
      <LectureContent params={props.params} />
    </Suspense>
  );
}

async function LectureContent({ params }: { params: PageProps<"/lectures/[lectureId]">["params"] }) {
  const { lectureId } = await params;
  const lecture = await getLecture(lectureId);
  if (!lecture) notFound();

  const { course, instructor } = lecture;
  const lectureReviews = await listReviews(lecture.id);

  return (
    <div className="mx-auto max-w-6xl px-6 pb-28 pt-10 lg:pb-0">
      <Link href={`/courses/${course.id}`} className="text-sm text-ink-soft underline-offset-4 hover:underline">
        {courseLabel(course)}
      </Link>

      <div className="mt-8 grid gap-14 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div>
          <h1 className="font-serif text-[34px] font-bold leading-[1.3]">{lecture.title}</h1>
          <p className="mt-4 max-w-[60ch] text-lg leading-relaxed text-ink-soft">{lecture.summary}</p>
          <p className="mt-5 flex flex-wrap gap-x-6 gap-y-1 text-sm">
            <span>{lecture.reviewCount > 0 ? `평점 ${lecture.rating} (후기 ${lecture.reviewCount}개)` : "아직 후기 없음"}</span>
            <span>수강생 {lecture.sales}명</span>
            <span>{materialsLabel(lecture.materials)}</span>
            {lecture.offline && <span>오프라인 수업 정원 {lecture.offline.capacity}명</span>}
          </p>


          <div className="mt-12">
            <SyllabusRow label="강사">
              <Link
                href={`/instructors/${instructor.id}`}
                className="font-serif text-xl font-bold underline-offset-4 hover:underline"
              >
                {instructor.name}
              </Link>
              <p className="mt-0.5 text-sm text-ink-soft">
                {instructorMeta(instructor)}
              </p>
              <div className="mt-4">
                <VerifiedBadge
                  grade={instructor.grade}
                  label={instructor.proof}
                  size="lg"
                />
              </div>
              <p className="mt-4 max-w-[60ch] leading-relaxed">{instructor.bio}</p>
              <Link
                href={`/instructors/${instructor.id}`}
                className="mt-4 inline-block text-sm font-medium underline underline-offset-4"
              >
                {instructor.name} 선배의 다른 강의와 후기 보기
              </Link>
            </SyllabusRow>

            <SyllabusRow label="다루는 내용">
              <ul className="space-y-2.5 leading-relaxed">
                {lecture.covers.map((c) => (
                  <li key={c} className="relative pl-4 before:absolute before:left-0 before:top-[0.7em] before:h-px before:w-2 before:bg-ink-faint">
                    {c}
                  </li>
                ))}
              </ul>
            </SyllabusRow>

            <SyllabusRow label="자료">
              {lecture.materials.length === 0 ? (
                <p className="text-ink-soft">자료를 준비하고 있어요.</p>
              ) : (
                <ol>
                  {lecture.materials.map((m) => (
                    <li
                      key={m.id}
                      className="flex items-baseline justify-between gap-6 border-t border-rule py-3 first:border-t-0 first:pt-0"
                    >
                      <span>
                        {m.title}
                        {m.preview && (
                          <MaterialDownload
                            id={m.id}
                            className="ml-3 inline-flex items-center gap-1 text-sm font-medium underline underline-offset-4"
                          >
                            <FileDown size={14} aria-hidden />
                            맛보기 받기
                          </MaterialDownload>
                        )}
                      </span>
                      <span className="shrink-0 text-sm text-ink-soft">{m.pages ? `${m.pages}쪽` : "PDF"}</span>
                    </li>
                  ))}
                </ol>
              )}
              <p className="mt-4 text-sm text-ink-soft">PDF로 받아요. 받을 때마다 내 학번이 찍혀요.</p>
            </SyllabusRow>

            {lecture.offline && (
              <SyllabusRow label="오프라인 수업">
                <p className="leading-relaxed">
                  자료 + 오프라인({won(lecture.offline.price)})을 사면 선배와 직접 만나는 수업에 참여해요. 일정과 장소는 선배가 여는
                  오픈채팅방에서 함께 정해요.
                </p>
                <p className="mt-2 text-sm text-ink-soft">
                  정원 {lecture.offline.capacity}명, {lecture.offline.remaining > 0 ? `${lecture.offline.remaining}자리 남음` : "정원이 찼어요"}
                </p>
              </SyllabusRow>
            )}

            <SyllabusRow label={`후기 ${lecture.reviewCount}개`}>
              <Suspense fallback={null}>
                <ReviewSlot lectureId={lecture.id} />
              </Suspense>
              {lectureReviews.length > 0 ? (
                <ul>
                  {lectureReviews.map((r) => (
                    <li key={r.text} className="border-t border-rule py-5 first:border-t-0 first:pt-0">
                      <p className="max-w-[60ch] leading-relaxed">{r.text}</p>
                      <p className="mt-2 text-sm text-ink-soft">
                        별점 {r.rating}/5, {r.author}, {koDate(r.date)}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-ink-soft">아직 후기가 없어요.</p>
              )}
            </SyllabusRow>
          </div>
        </div>

        <aside id="purchase" className="scroll-mt-8 lg:sticky lg:top-8 lg:self-start">
          {/* 로그인·수강 여부는 요청 시점에 확인한다. 확인 전에는 결제 상자를 먼저 보여준다 */}
          <Suspense fallback={<PurchaseFallback lecture={lecture} />}>
            <PurchaseSlot lecture={lecture} />
          </Suspense>
        </aside>
      </div>
    </div>
  );
}
