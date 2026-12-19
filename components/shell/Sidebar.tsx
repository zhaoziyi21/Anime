"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  PenLine,
  FolderKanban,
  Library,
  User,
  Film,
  type LucideIcon,
} from "lucide-react";

const items: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/home", label: "创作", icon: PenLine },
  { href: "/projects", label: "项目", icon: FolderKanban },
  { href: "/assets", label: "资产", icon: Library },
  { href: "/works", label: "作品", icon: Film },
  { href: "/profile", label: "个人中心", icon: User },
];

export function Sidebar() {
  const pathname = usePathname();

  return (
    <aside className="flex w-56 flex-col border-r-2 border-ink-200 bg-white">
      <div className="flex h-14 items-center gap-2.5 border-b-2 border-ink-200 px-4">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand text-base font-bold text-white shadow-soft">
          漫
        </div>
        <span className="font-display text-base font-semibold tracking-wide text-ink-900">
          Anime AI
        </span>
      </div>

      <nav className="flex-1 space-y-1.5 p-3">
        {items.map((item) => {
          const active =
            pathname === item.href || pathname.startsWith(item.href + "/");
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center gap-3 rounded-lg border-2 px-3 py-2 text-sm transition ${
                active
                  ? "border-ink-200 bg-brand font-medium text-white shadow-soft"
                  : "border-transparent text-ink-500 hover:bg-ink-50 hover:text-ink-900"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span className="flex-1">{item.label}</span>
              {active && <span className="text-[10px]">▶</span>}
            </Link>
          );
        })}
      </nav>

      <div className="border-t-2 border-ink-200 p-3">
        <div className="halftone-bg mb-2 h-5 rounded" />
        <div className="text-xs text-ink-400">v0.1.0</div>
      </div>
    </aside>
  );
}
