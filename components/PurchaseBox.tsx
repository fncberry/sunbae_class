"use client";

import { useActionState, useState } from "react";
import { startCheckout, type CheckoutState } from "@/app/(main)/checkout/actions";
import { won } from "@/lib/format";

type Props = {
  lectureId: string;
  price: number;
  /** 자료 + 오프라인 (구매 방식 값 study) */
  offline?: { price: number; capacity: number; remaining: number };
  materialCount: number;
};

export function PurchaseBox({ lectureId, price, offline, materialCount }: Props) {
  const [option, setOption] = useState<"video" | "study">("video");
  const [state, action, pending] = useActionState<CheckoutState, FormData>(startCheckout, { status: "idle" });
  const offlineFull = offline !== undefined && offline.remaining <= 0;
  const selectedPrice = option === "study" && offline ? offline.price : price;
  const materialDesc = materialCount > 0 ? `PDF 자료 ${materialCount}개` : "PDF 자료";

  return (
    <form action={action} className="rounded-ui border border-ink p-6">
      <input type="hidden" name="lectureId" value={lectureId} />
      <fieldset>
        <legend className="text-sm font-semibold text-ink-soft">구매 방식</legend>
        <div className="mt-3">
          <Option
            value="video"
            checked={option === "video"}
            onSelect={() => setOption("video")}
            title="자료"
            desc={`${materialDesc}를 바로 받아요`}
            price={price}
          />
          {offline && (
            <Option
              value="study"
              checked={option === "study"}
              disabled={offlineFull}
              onSelect={() => setOption("study")}
              title="자료 + 오프라인"
              desc={
                offlineFull
                  ? `자료에 선배와 만나는 오프라인 수업 추가. ${offline.capacity}명 정원이 찼어요`
                  : `자료에 선배와 만나는 오프라인 수업 추가. 일정은 오픈채팅방에서 정해요. ${offline.capacity}명 중 ${offline.remaining}자리 남음`
              }
              price={offline.price}
            />
          )}
        </div>
      </fieldset>

      <label className="mt-5 flex items-start gap-2.5 border-t border-rule pt-5 text-sm leading-relaxed">
        <input type="checkbox" name="agreeNoRefund" required className="mt-1 size-4 shrink-0 accent-ink" />
        <span>
          <span className="font-semibold">결제 후에는 환불되지 않아요.</span> 맛보기 자료로 먼저 확인했고, 이에 동의해요.
        </span>
      </label>

      {state.status === "error" && (
        <p key={state.at} role="alert" className="mt-4 text-sm leading-relaxed text-pen">
          {state.message}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="mt-5 w-full rounded-ui bg-pen py-3.5 font-semibold text-paper hover:bg-pen-dark disabled:opacity-60"
      >
        {pending ? "주문 만드는 중…" : `${won(selectedPrice)} 결제하기`}
      </button>
      <p className="mt-2 text-center text-xs text-ink-faint">그로블 결제 페이지로 이동해요</p>

      <ul className="mt-6 space-y-2.5 border-t border-rule pt-5 text-sm leading-relaxed text-ink-soft">
        <li>결제하면 강의실에서 바로 받을 수 있어요.</li>
        <li>받는 자료마다 내 학번이 찍혀요. 다른 사람과 나누면 안 돼요.</li>
        <li>자료가 열리지 않거나 오프라인 수업이 열리지 않으면 전액 환불해요.</li>
      </ul>
    </form>
  );
}

function Option({
  value,
  checked,
  disabled,
  onSelect,
  title,
  desc,
  price,
}: {
  value: "video" | "study";
  checked: boolean;
  disabled?: boolean;
  onSelect: () => void;
  title: string;
  desc: string;
  price: number;
}) {
  return (
    <label
      className={`flex items-start gap-3 border-t border-rule py-4 first:border-t-0 first:pt-1 ${disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}
    >
      <input
        type="radio"
        name="option"
        value={value}
        checked={checked}
        disabled={disabled}
        onChange={onSelect}
        className="mt-[5px] shrink-0 accent-ink"
      />
      <span className="flex-1">
        <span className="flex items-baseline justify-between gap-4">
          <span className={checked ? "font-semibold" : ""}>{title}</span>
          <span className={checked ? "font-semibold" : "text-ink-soft"}>{won(price)}</span>
        </span>
        <span className="mt-1 block text-sm leading-relaxed text-ink-soft">{desc}</span>
      </span>
    </label>
  );
}
