"use client";

import { useCallback, useEffect, useState } from "react";
import { Trash2, Upload } from "lucide-react";

type PayMethod = "alipay" | "wechat";
type QrInfo = { url: string; updatedAt: string };

type Order = {
  id: string;
  orderNo: string;
  amountCents: number;
  method: string;
  status: string;
  remark: string | null;
  voucherAssetId: string | null;
  createdAt: string;
  user: { account: string };
};

type User = {
  id: string;
  account: string;
  email: string | null;
  role: string;
  balanceCents: number;
  frozenCents: number;
  createdAt: string;
  _count: { jobs: number; works: number };
};

export function AdminClient() {
  const [tab, setTab] = useState<"orders" | "users" | "payqr">("orders");
  const [orders, setOrders] = useState<Order[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [denied, setDenied] = useState(false);
  const [resetPwd, setResetPwd] = useState<{ id: string; pwd: string } | null>(null);
  const [qr, setQr] = useState<Record<PayMethod, QrInfo | null>>({
    alipay: null,
    wechat: null,
  });
  const [qrMsg, setQrMsg] = useState("");

  const loadOrders = useCallback(async () => {
    const res = await fetch("/api/admin/orders");
    if (res.status === 403) {
      setDenied(true);
      return;
    }
    setOrders((await res.json()).orders);
  }, []);

  const loadUsers = useCallback(async () => {
    const res = await fetch("/api/admin/users");
    if (res.ok) setUsers((await res.json()).users);
  }, []);

  const loadQr = useCallback(async () => {
    const res = await fetch("/api/admin/pay-qr", { cache: "no-store" });
    if (res.ok) setQr((await res.json()).qr);
  }, []);

  useEffect(() => {
    loadOrders();
    loadUsers();
    loadQr();
  }, [loadOrders, loadUsers, loadQr]);

  async function uploadQr(method: PayMethod, file: File) {
    const fd = new FormData();
    fd.append("method", method);
    fd.append("file", file);
    setQrMsg("上传中…");
    const res = await fetch("/api/admin/pay-qr", { method: "POST", body: fd });
    if (res.ok) {
      setQr((await res.json()).qr);
      setQrMsg("已保存，充值页刷新后即可扫码");
    } else {
      const data = await res.json().catch(() => null);
      setQrMsg(data?.error || "上传失败");
    }
  }

  async function deleteQr(method: PayMethod) {
    const res = await fetch(`/api/admin/pay-qr?method=${method}`, { method: "DELETE" });
    if (res.ok) {
      setQr((await res.json()).qr);
      setQrMsg("已删除");
    }
  }

  async function confirm(id: string) {
    await fetch(`/api/admin/orders/${id}/confirm`, { method: "POST" });
    await loadOrders();
    await loadUsers();
  }

  async function resetPassword(id: string, pwd: string) {
    await fetch(`/api/admin/users/${id}/reset`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: pwd }),
    });
    setResetPwd(null);
  }

  if (denied) {
    return (
      <div className="py-20 text-center text-sm text-ink-400">
        无权限：仅管理员可访问
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-5 flex gap-1 border-b border-ink-200">
        {(["orders", "users", "payqr"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${
              tab === t
                ? "border-brand font-medium text-brand-600"
                : "border-transparent text-ink-500"
            }`}
          >
            {t === "orders" ? "充值订单" : t === "users" ? "用户管理" : "收款码"}
          </button>
        ))}
      </div>

      {tab === "orders" ? (
        <div className="overflow-hidden rounded-xl border border-ink-200 bg-white">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-ink-100 bg-ink-50 text-left text-xs text-ink-500">
                <th className="px-4 py-2">订单号</th>
                <th className="px-4 py-2">用户</th>
                <th className="px-4 py-2">金额</th>
                <th className="px-4 py-2">方式</th>
                <th className="px-4 py-2">备注</th>
                <th className="px-4 py-2">状态</th>
                <th className="px-4 py-2">操作</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id} className="border-b border-ink-100">
                  <td className="px-4 py-2 font-mono text-xs">{o.orderNo}</td>
                  <td className="px-4 py-2">{o.user.account}</td>
                  <td className="px-4 py-2">￥{(o.amountCents / 100).toFixed(2)}</td>
                  <td className="px-4 py-2">{o.method === "alipay" ? "支付宝" : "微信"}</td>
                  <td className="px-4 py-2 text-xs text-ink-500">{o.remark || "—"}</td>
                  <td className="px-4 py-2">
                    {o.status === "PENDING" ? (
                      <span className="rounded bg-amber-50 px-1.5 py-0.5 text-xs text-amber-600">
                        待支付
                      </span>
                    ) : (
                      <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-xs text-emerald-600">
                        已到账
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2">
                    {o.status === "PENDING" && (
                      <button
                        onClick={() => confirm(o.id)}
                        className="rounded bg-brand px-2 py-1 text-xs text-white hover:bg-brand-600"
                      >
                        确认入账
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : tab === "users" ? (
        <div className="overflow-hidden rounded-xl border border-ink-200 bg-white">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-ink-100 bg-ink-50 text-left text-xs text-ink-500">
                <th className="px-4 py-2">账号</th>
                <th className="px-4 py-2">角色</th>
                <th className="px-4 py-2">余额</th>
                <th className="px-4 py-2">任务/作品</th>
                <th className="px-4 py-2">注册时间</th>
                <th className="px-4 py-2">操作</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-b border-ink-100">
                  <td className="px-4 py-2">{u.account}</td>
                  <td className="px-4 py-2">
                    {u.role === "ADMIN" ? "管理员" : "用户"}
                  </td>
                  <td className="px-4 py-2">￥{(u.balanceCents / 100).toFixed(2)}</td>
                  <td className="px-4 py-2 text-xs text-ink-500">
                    {u._count.jobs} / {u._count.works}
                  </td>
                  <td className="px-4 py-2 text-xs text-ink-400">
                    {new Date(u.createdAt).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-2">
                    <button
                      onClick={() => setResetPwd({ id: u.id, pwd: "" })}
                      className="rounded border border-ink-200 px-2 py-1 text-xs text-ink-600 hover:bg-ink-50"
                    >
                      重置密码
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-xs text-ink-500">
            上传支付宝 / 微信收款码后，超市「订单待支付」会直接展示对应二维码；同一方式只保留最新一张（≤ 5MB）。
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            {(["alipay", "wechat"] as const).map((m) => {
              const label = m === "alipay" ? "支付宝" : "微信";
              const item = qr[m];
              return (
                <div key={m} className="rounded-xl border border-ink-200 bg-white p-4">
                  <div className="text-sm font-medium text-ink-900">{label}收款码</div>
                  <div className="mt-3 flex h-48 items-center justify-center rounded-lg border border-dashed border-ink-200 bg-ink-50">
                    {item ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.url}
                        alt={`${label}收款码`}
                        className="h-full w-full object-contain p-2"
                      />
                    ) : (
                      <span className="text-xs text-ink-400">未上传</span>
                    )}
                  </div>
                  <div className="mt-3 flex gap-2">
                    <label className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-brand py-2 text-xs font-medium text-white hover:bg-brand-600">
                      <Upload className="h-3.5 w-3.5" />
                      {item ? "替换" : "上传"}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) uploadQr(m, f);
                          e.currentTarget.value = "";
                        }}
                      />
                    </label>
                    {item && (
                      <button
                        onClick={() => deleteQr(m)}
                        className="flex items-center gap-1 rounded-lg border border-ink-200 px-3 py-2 text-xs text-ink-600 hover:bg-ink-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> 删除
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {qrMsg && <p className="text-xs text-ink-500">{qrMsg}</p>}
        </div>
      )}

      {resetPwd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-soft">
            <h2 className="mb-4 text-base font-semibold text-ink-900">重置密码</h2>
            <input
              value={resetPwd.pwd}
              onChange={(e) => setResetPwd({ ...resetPwd, pwd: e.target.value })}
              placeholder="新密码（至少 8 位）"
              className="w-full rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm outline-none focus:border-brand"
            />
            <button
              onClick={() => resetPassword(resetPwd.id, resetPwd.pwd)}
              className="mt-4 w-full rounded-lg bg-brand py-2.5 text-sm font-medium text-white hover:bg-brand-600"
            >
              确认重置
            </button>
            <button
              onClick={() => setResetPwd(null)}
              className="mt-2 w-full rounded-lg border border-ink-200 py-2.5 text-sm text-ink-600 hover:bg-ink-50"
            >
              取消
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
