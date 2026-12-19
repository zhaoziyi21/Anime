"use client";

import { useRouter } from "next/navigation";
import { Wallet, ShoppingBag, BarChart3, LogOut } from "lucide-react";
import { formatCents } from "@/lib/money";

export function Topbar({
  account,
  balanceCents,
}: {
  account: string;
  balanceCents: number;
}) {
  const router = useRouter();

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <header className="flex h-14 items-center justify-between border-b-2 border-ink-200 bg-white px-6">
      <div className="text-sm text-ink-400">
        欢迎，<span className="font-medium text-ink-900">{account}</span>
      </div>
      <div className="flex items-center gap-2">
        <span className="btn-elastic flex items-center gap-1.5 rounded-lg border-2 border-ink-200 bg-ink-50 px-3 py-1.5 text-sm font-semibold text-ink-900 shadow-soft">
          <Wallet className="h-4 w-4 text-brand" />￥{formatCents(balanceCents)}
        </span>
        <button
          onClick={() => router.push("/shop")}
          className="btn-elastic flex items-center gap-1.5 rounded-lg border-2 border-ink-200 px-3 py-1.5 text-sm text-ink-600 transition hover:bg-ink-50"
          title="超市"
        >
          <ShoppingBag className="h-4 w-4" />
          超市
        </button>
        <button
          onClick={() => router.push("/stats")}
          className="btn-elastic flex items-center gap-1.5 rounded-lg border-2 border-ink-200 px-3 py-1.5 text-sm text-ink-600 transition hover:bg-ink-50"
          title="消耗统计"
        >
          <BarChart3 className="h-4 w-4" />
          消耗统计
        </button>
        <button
          onClick={logout}
          className="btn-elastic flex items-center gap-1.5 rounded-lg border-2 border-ink-200 px-3 py-1.5 text-sm text-ink-600 transition hover:bg-red-50 hover:text-red-600"
          title="退出登录"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
