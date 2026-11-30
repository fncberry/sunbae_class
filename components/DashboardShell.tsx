import Link from "next/link";

type NavItem = { label: string; href: string; active?: boolean };

export function DashboardShell({
  area,
  nav,
  tools,
  children,
}: {
  area: string;
  nav: NavItem[];
  /** 메뉴 아래에 두는 도구 (운영자: 목록 새로고침) */
  tools?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen md:flex">
      {/* 768px 미만: 왼쪽 메뉴 대신 위쪽 메뉴 줄 */}
      <header className="border-b border-rule px-6 py-4 md:hidden">
        <div className="flex items-baseline justify-between gap-4">
          <Link href="/" className="font-serif text-lg font-bold">
            선배클래스 <span className="ml-1 text-sm font-normal text-ink-faint">{area}</span>
          </Link>
          <Link href="/" className="shrink-0 text-sm text-ink-soft underline-offset-4 hover:underline">
            사이트로
          </Link>
        </div>
        <nav className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-[15px]">
          {nav.map((item) => (
            <Link
              key={item.label}
              href={item.href}
              aria-current={item.active ? "page" : undefined}
              className={item.active ? "font-semibold underline underline-offset-4" : "text-ink-soft hover:text-ink"}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        {tools && <div className="mt-3">{tools}</div>}
      </header>
      <aside className="hidden w-56 shrink-0 flex-col border-r border-rule px-6 py-6 md:flex">
        <Link href="/" className="font-serif text-xl font-bold">
          선배클래스
        </Link>
        <p className="mt-8 text-sm text-ink-faint">{area}</p>
        <nav className="mt-3 text-[15px]">
          {nav.map((item) => (
            <Link
              key={item.label}
              href={item.href}
              className={`block border-l-2 py-1.5 pl-3 ${
                item.active ? "border-ink font-semibold" : "border-transparent text-ink-soft hover:text-ink"
              }`}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        {tools && <div className="mt-8">{tools}</div>}
        <Link href="/" className="mt-auto text-sm text-ink-soft underline-offset-4 hover:underline">
          사이트로 돌아가기
        </Link>
      </aside>
      <div className="min-w-0 flex-1 overflow-x-hidden">{children}</div>
    </div>
  );
}
