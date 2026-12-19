"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";

export function CreateProjectCard() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [hint, setHint] = useState("");
  const [loading, setLoading] = useState(false);

  async function onCreate() {
    if (!name.trim()) {
      setHint("请输入项目名称");
      return;
    }
    setLoading(true);
    setHint("");
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), description: desc.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setHint(data.error || "创建失败");
        return;
      }
      const canvas = data.project.canvases[0];
      router.push(`/canvas/${canvas.id}`);
    } catch {
      setHint("网络错误，请重试");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative overflow-hidden rounded-2xl border-2 border-brand-200 bg-gradient-to-br from-brand-50 via-ink-50 to-ink-50 p-6 shadow-soft">
      <div className="halftone-bg pointer-events-none absolute inset-0 opacity-60" />
      <div className="relative">
        <div className="mb-1 flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-brand" />
          <h2 className="font-display text-lg font-semibold text-ink-900">创建项目</h2>
        </div>
        <p className="mb-5 text-sm text-ink-500">项目可包含多个画布，是漫剧的起点</p>

        <div className="space-y-3">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="项目名称"
            className="w-full rounded-lg border-2 border-ink-200 bg-ink-50 px-3 py-2 text-sm outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/20"
          />
          <textarea
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            placeholder="项目描述（可选，一句话故事梗概，用于一键成片）"
            rows={3}
            className="w-full resize-none rounded-lg border-2 border-ink-200 bg-ink-50 px-3 py-2 text-sm outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/20"
          />
          <button
            onClick={onCreate}
            disabled={loading}
            className="btn-elastic w-full rounded-lg bg-brand py-2.5 text-sm font-medium text-white shadow-soft transition hover:bg-brand-600 disabled:opacity-50"
          >
            {loading ? "创建中…" : "创建"}
          </button>
          {hint && <p className="text-center text-xs text-ink-400">{hint}</p>}
        </div>
      </div>
    </div>
  );
}
