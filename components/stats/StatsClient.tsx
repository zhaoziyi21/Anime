"use client";

import { useEffect, useState } from "react";

type Stats = {
  balanceCents: number;
  totalConsumed: number;
  days: { date: string; total: number }[];
  modelBars: { modelId: string; total: number }[];
  details: { modelId: string; type: string; costCents: number; usage: any; createdAt: string }[];
};

export function StatsClient() {
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    fetch("/api/stats")
      .then((r) => r.json())
      .then((d) => setStats(d));
  }, []);

  if (!stats) return <div className="py-20 text-center text-sm text-ink-400">加载中…</div>;

  const maxDay = Math.max(1, ...stats.days.map((d) => d.total));
  const maxModel = Math.max(1, ...stats.modelBars.map((m) => m.total));

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-6 grid grid-cols-2 gap-4">
        <div className="rounded-2xl border border-ink-200 bg-white p-5 shadow-soft">
          <div className="text-sm text-ink-500">余额</div>
          <div className="mt-1 text-2xl font-semibold text-ink-900">
            ￥{(stats.balanceCents / 100).toFixed(2)}
          </div>
        </div>
        <div className="rounded-2xl border border-ink-200 bg-white p-5 shadow-soft">
          <div className="text-sm text-ink-500">总消耗</div>
          <div className="mt-1 text-2xl font-semibold text-brand-600">
            ￥{(stats.totalConsumed / 100).toFixed(2)}
          </div>
        </div>
      </div>

      <div className="mb-6 rounded-2xl border border-ink-200 bg-white p-5 shadow-soft">
        <div className="mb-4 text-sm font-medium text-ink-700">七天消耗</div>
        <div className="flex h-32 items-end gap-2">
          {stats.days.map((d) => (
            <div key={d.date} className="flex flex-1 flex-col items-center gap-1">
              <div
                className="w-full rounded-t bg-brand"
                style={{ height: `${(d.total / maxDay) * 100}px` }}
                title={`${d.date} ￥${(d.total / 100).toFixed(2)}`}
              />
              <span className="text-[10px] text-ink-400">{d.date.slice(5)}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="mb-6 rounded-2xl border border-ink-200 bg-white p-5 shadow-soft">
        <div className="mb-4 text-sm font-medium text-ink-700">各模型消耗</div>
        {stats.modelBars.length === 0 ? (
          <div className="py-4 text-center text-sm text-ink-400">暂无消耗</div>
        ) : (
          <div className="space-y-2">
            {stats.modelBars.map((m) => (
              <div key={m.modelId} className="flex items-center gap-2">
                <span className="w-40 truncate text-xs text-ink-600">{m.modelId}</span>
                <div className="h-4 flex-1 rounded bg-ink-100">
                  <div
                    className="h-full rounded bg-brand"
                    style={{ width: `${(m.total / maxModel) * 100}%` }}
                  />
                </div>
                <span className="w-16 text-right text-xs text-ink-500">
                  ￥{(m.total / 100).toFixed(2)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-soft">
        <div className="border-b border-ink-100 px-5 py-3 text-sm font-medium text-ink-700">
          消耗明细
        </div>
        {stats.details.length === 0 ? (
          <div className="py-8 text-center text-sm text-ink-400">暂无明细</div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-ink-100 bg-ink-50 text-left text-xs text-ink-500">
                <th className="px-4 py-2">模型</th>
                <th className="px-4 py-2">类型</th>
                <th className="px-4 py-2">用量</th>
                <th className="px-4 py-2">消耗</th>
                <th className="px-4 py-2">时间</th>
              </tr>
            </thead>
            <tbody>
              {stats.details.map((d, i) => (
                <tr key={i} className="border-b border-ink-100">
                  <td className="px-4 py-2">{d.modelId}</td>
                  <td className="px-4 py-2">{d.type}</td>
                  <td className="px-4 py-2 text-xs text-ink-500">
                    {d.usage ? JSON.stringify(d.usage) : "—"}
                  </td>
                  <td className="px-4 py-2">￥{(d.costCents / 100).toFixed(2)}</td>
                  <td className="px-4 py-2 text-xs text-ink-400">
                    {new Date(d.createdAt).toLocaleString()}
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
