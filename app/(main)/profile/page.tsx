import { redirect } from "next/navigation";
import Link from "next/link";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatCents } from "@/lib/money";
import { Wallet, HardDrive, ReceiptText, Moon, LogOut } from "lucide-react";
import { LogoutButton } from "@/components/profile/LogoutButton";

export default async function ProfilePage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const user = await db.user.findUnique({
    where: { id: session.userId },
    select: { account: true, email: true, role: true, balanceCents: true, createdAt: true },
  });
  if (!user) redirect("/login");

  const [used, orderCount] = await Promise.all([
    db.asset.aggregate({ where: { userId: session.userId }, _sum: { size: true } }),
    db.rechargeOrder.count({ where: { userId: session.userId } }),
  ]);

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-6 rounded-2xl border border-ink-200 bg-white p-6 shadow-soft">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 text-xl font-semibold text-brand-600">
            {user.account.slice(0, 1).toUpperCase()}
          </div>
          <div>
            <h1 className="text-lg font-semibold text-ink-900">{user.account}</h1>
            <p className="text-sm text-ink-400">
              {user.email || "未绑定邮箱"} ·{" "}
              {user.role === "ADMIN" ? "管理员" : "普通用户"}
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <Row icon={Wallet} label="余额" value={`￥${formatCents(user.balanceCents)}`} />
        <Row icon={HardDrive} label="存储空间" value={`已用 ${formatBytes(used._sum.size ?? 0)}`} />
        <Row icon={ReceiptText} label="购买记录" value={orderCount > 0 ? `${orderCount} 笔（见 超市）` : "暂无记录"} />
        <Row icon={Moon} label="模式切换（日/夜）" value="即将上线" />
      </div>

      <div className="mt-6">
        <Link href="/about" className="mb-3 inline-block text-sm text-ink-500 hover:text-brand">
          关于 / 用户协议 / 隐私政策 / 退款规则
        </Link>
        <LogoutButton />
      </div>
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function Row({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Wallet;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-center justify-between rounded-xl border border-ink-200 bg-white px-4 py-3">
      <div className="flex items-center gap-3">
        <Icon className="h-4 w-4 text-ink-400" />
        <span className="text-sm text-ink-700">{label}</span>
      </div>
      <span className="text-sm font-medium text-ink-900">{value}</span>
    </div>
  );
}
