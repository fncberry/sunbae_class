import Link from "next/link";
import { Suspense } from "react";
import { signOut } from "@/app/(main)/login/actions";
import { getCurrentUser } from "@/lib/auth";

const LINKS = [
  { href: "/courses", label: "과목 찾기" },
  { href: "/instructor", label: "강사 지원" },
  { href: "/my", label: "내 강의" },
];

export function SiteHeader() {
  return (
    <header className="border-b border-rule">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-10 px-6">
        <Link href="/" className="font-serif text-xl font-bold">
          선배클래스
        </Link>
        <nav className="hidden items-center gap-7 text-[15px] text-ink-soft md:flex">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} className="hover:text-ink">
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto">
          {/* 세션을 읽는 부분만 요청 시점에 그린다. 나머지 헤더는 정적 */}
          <Suspense fallback={<LoginLink />}>
            <UserMenu />
          </Suspense>
        </div>
      </div>
      {/* 768px 미만: 메뉴를 로고 아래 한 줄로 */}
      <nav className="mx-auto flex max-w-6xl gap-6 px-6 pb-3 text-[15px] text-ink-soft md:hidden">
        {LINKS.map((l) => (
          <Link key={l.href} href={l.href} className="hover:text-ink">
            {l.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}

async function UserMenu() {
  const user = await getCurrentUser();
  if (!user) return <LoginLink />;

  return (
    <div className="flex items-center gap-4 text-sm">
      <span className="hidden text-ink-soft sm:inline" title={user.email}>
        {user.nickname ?? user.email.split("@")[0]}
      </span>
      {user.role === "admin" && (
        <Link href="/admin" className="text-ink-soft underline underline-offset-4 hover:text-ink">
          운영
        </Link>
      )}
      <form action={signOut}>
        <button type="submit" className="rounded-ui border border-ink-faint px-4 py-1.5 font-medium hover:border-ink">
          로그아웃
        </button>
      </form>
    </div>
  );
}

function LoginLink() {
  return (
    <Link
      href="/login"
      className="rounded-ui border border-ink px-4 py-1.5 text-sm font-medium hover:bg-ink hover:text-paper"
    >
      로그인
    </Link>
  );
}
