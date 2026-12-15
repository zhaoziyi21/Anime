"use client";

import { useCallback, useEffect, useState } from "react";
import { Upload, CheckCircle } from "lucide-react";

type Order = {
  id: string;
  orderNo: string;
  amountCents: number;
  method: string;
  status: string;
  remark: string | null;
  createdAt: string;
  confirmedAt: string | null;
};

const PRESETS = [10, 20, 50, 100, 200];

type PayMethod = "alipay" | "wechat";
type QrInfo = { url: string; updatedAt: string };

export function ShopClient() {
  const [amount, setAmount] = useState<number>(20);
  const [custom, setCustom] = useState("");
  const [method, setMethod] = useState<PayMethod>("alipay");
  const [orders, setOrders] = useState<Order[]>([]);
  const [active, setActive] = useState<Order | null>(null);
  const [remark, setRemark] = useState("");
  const [voucher, setVoucher] = useState<File | null>(null);
  const [msg, setMsg] = useState("");
  const [qr, setQr] = useState<Record<PayMethod, QrInfo | null>>({
    alipay: null,
    wechat: null,
  });

  const load = useCallback(async () => {
    const res = await fetch("/api/recharge/orders");
    if (res.ok) setOrders((await res.json()).orders);
  }, []);

  const loadQr = useCallback(async () => {
    const res = await fetch("/api/pay-qr", { cache: "no-store" });
    if (res.ok) setQr((await res.json()).qr);
  }, []);

  useEffect(() => {
    load();
    loadQr();
  }, [load, loadQr]);

  const finalAmount = custom ? parseFloat(custom) * 100 : amount * 100;
  const activeQr = active ? qr[active.method as PayMethod] : null;
  const activeMethodLabel = active?.method === "wechat" ? "微信" : "支付宝";

  async function createOrder() {
    if (!finalAmount || finalAmount < 100) {
      setMsg("请输入有效金额（≥1 元）");
      return;
    }
    const res = await fetch("/api/recharge/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amountCents: Math.round(finalAmount), method }),
    });
    if (res.ok) {
      const d = await res.json();
      setActive(d.order);
      setMsg("");
      load();
    }
  }

  async function submitInfo() {
    if (!active) return;
    const fd = new FormData();
    fd.append("remark", remark);
    if (voucher) fd.append("voucher", voucher);
    const res = await fetch(`/api/recharge/orders/${active.id}/submit`, {
      method: "POST",
      body: fd,
    });
    if (res.ok) {
      setMsg("已提交转账信息，等待管理员确认入账");
      setActive(null);
      setRemark("");
      setVoucher(null);
      load();
    }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="mb-5 text-lg font-semibold text-ink-900">超市 · 充值</h1>

      <div className="rounded-2xl border border-ink-200 bg-white p-6 shadow-soft">
        <div className="mb-4 text-sm font-medium text-ink-700">选择充值金额</div>
        <div className="grid grid-cols-5 gap-2">
          {PRESETS.map((p) => (
            <button
              key={p}
              onClick={() => {
                setAmount(p);
                setCustom("");
              }}
              className={`rounded-lg border py-3 text-sm font-medium transition ${
                !custom && amount === p
                  ? "border-brand bg-brand-50 text-brand-600"
                  : "border-ink-200 text-ink-700 hover:border-brand"
              }`}
            >
              ￥{p}
            </button>
          ))}
        </div>
        <input
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          placeholder="自定义金额（1 ~ 50000 元）"
          type="number"
          className="mt-3 w-full rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm outline-none focus:border-brand"
        />

        <div className="mt-4 flex gap-2">
          {(["alipay", "wechat"] as const).map((m) => (
            <button
              key={m}
              onClick={() => setMethod(m)}
              className={`flex-1 rounded-lg border py-2.5 text-sm transition ${
                method === m
                  ? "border-brand bg-brand-50 text-brand-600"
                  : "border-ink-200 text-ink-700"
              }`}
            >
              {m === "alipay" ? "支付宝" : "微信"}
            </button>
          ))}
        </div>

        <button
          onClick={createOrder}
          className="mt-4 w-full rounded-lg bg-brand py-2.5 text-sm font-medium text-white transition hover:bg-brand-600"
        >
          生成充值订单
        </button>
      </div>

      {active && (
        <div className="mt-4 rounded-2xl border border-ink-200 bg-white p-6 shadow-soft">
          <h2 className="text-sm font-semibold text-ink-900">订单待支付</h2>
          <div className="mt-3 rounded-lg bg-ink-50 p-4 text-sm">
            <div className="flex justify-between py-1">
              <span className="text-ink-500">订单号</span>
              <span className="font-mono">{active.orderNo}</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-ink-500">金额</span>
              <span className="font-semibold">￥{(active.amountCents / 100).toFixed(2)}</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-ink-500">方式</span>
              <span>{active.method === "alipay" ? "支付宝" : "微信"}</span>
            </div>
          </div>
          <div className="mt-4">
            {activeQr ? (
              <div className="rounded-xl border border-ink-200 bg-white p-4 text-center">
                <div className="text-xs text-ink-500">
                  请使用{activeMethodLabel}扫码支付
                </div>
                <div className="mt-1 text-lg font-semibold text-ink-900">
                  ￥{(active.amountCents / 100).toFixed(2)}
                </div>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={activeQr.url}
                  alt={`${activeMethodLabel}收款码`}
                  className="mx-auto mt-3 h-56 w-56 rounded-lg border border-ink-200 bg-white object-contain p-2"
                />
                <p className="mt-3 text-xs text-ink-400">
                  转账备注请填写订单号后 6 位「{active.orderNo.slice(-6)}」，方便核对入账。
                </p>
              </div>
            ) : (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">
                商家尚未上传{activeMethodLabel}收款码，请联系管理员获取。
              </p>
            )}
            <p className="mt-3 text-xs text-ink-400">
              支付完成后请在下方填写转账信息（管理员核对后确认入账）。
            </p>
            <input
              value={remark}
              onChange={(e) => setRemark(e.target.value)}
              placeholder="转账备注 / 时间 / 金额（用于核对）"
              className="w-full rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm outline-none focus:border-brand"
            />
            <label className="mt-2 flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-ink-300 px-3 py-2 text-sm text-ink-500 hover:border-brand">
              <Upload className="h-4 w-4" />
              {voucher ? voucher.name : "上传转账凭证截图"}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => setVoucher(e.target.files?.[0] ?? null)}
              />
            </label>
            <button
              onClick={submitInfo}
              className="mt-3 w-full rounded-lg bg-brand py-2.5 text-sm font-medium text-white transition hover:bg-brand-600"
            >
              提交转账信息
            </button>
          </div>
        </div>
      )}

      {msg && (
        <div className="mt-3 flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
          <CheckCircle className="h-4 w-4" /> {msg}
        </div>
      )}

      <h2 className="mb-3 mt-6 text-sm font-semibold text-ink-900">购买记录</h2>
      <div className="overflow-hidden rounded-xl border border-ink-200 bg-white">
        {orders.length === 0 ? (
          <div className="py-8 text-center text-sm text-ink-400">暂无记录</div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-ink-100 bg-ink-50 text-left text-xs text-ink-500">
                <th className="px-4 py-2">订单号</th>
                <th className="px-4 py-2">金额</th>
                <th className="px-4 py-2">方式</th>
                <th className="px-4 py-2">状态</th>
                <th className="px-4 py-2">时间</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id} className="border-b border-ink-100">
                  <td className="px-4 py-2 font-mono text-xs">{o.orderNo}</td>
                  <td className="px-4 py-2">￥{(o.amountCents / 100).toFixed(2)}</td>
                  <td className="px-4 py-2">{o.method === "alipay" ? "支付宝" : "微信"}</td>
                  <td className="px-4 py-2">
                    <StatusBadge status={o.status} />
                  </td>
                  <td className="px-4 py-2 text-xs text-ink-400">
                    {o.confirmedAt
                      ? new Date(o.confirmedAt).toLocaleString()
                      : new Date(o.createdAt).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    PENDING: "bg-amber-50 text-amber-600",
    PAID: "bg-emerald-50 text-emerald-600",
    CANCELLED: "bg-ink-100 text-ink-500",
  };
  const label: Record<string, string> = {
    PENDING: "待支付",
    PAID: "已到账",
    CANCELLED: "已取消",
  };
  return (
    <span className={`rounded px-1.5 py-0.5 text-xs ${map[status] ?? ""}`}>
      {label[status] ?? status}
    </span>
  );
}
