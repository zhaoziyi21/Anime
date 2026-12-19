"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Trash2, Download, Globe, Lock, Eye, Pencil, LayoutGrid } from "lucide-react";
import { WorkDetailDialog } from "./WorkDetailDialog";
import { WorkEditDialog } from "./WorkEditDialog";

type Work = {
  id: string;
  canvasId: string | null;
  title: string;
  description: string;
  isPublic: boolean;
  status: string;
  coverAssetId: string | null;
  mp4AssetId: string | null;
  createdAt: string;
  user: { account: string };
  _count: { favorites: number };
};

export function WorksClient() {
  const [works, setWorks] = useState<Work[]>([]);
  const [editing, setEditing] = useState<Work | null>(null);
  const [detail, setDetail] = useState<Work | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/works/mine");
    if (res.ok) setWorks((await res.json()).works);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function togglePublic(w: Work) {
    await fetch(`/api/works/${w.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isPublic: !w.isPublic }),
    });
    await load();
  }

  async function remove(id: string) {
    if (!confirm("删除该作品？")) return;
    await fetch(`/api/works/${id}`, { method: "DELETE" });
    await load();
  }

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-5 flex items-center justify-between">
        <h1 className="text-lg font-semibold text-ink-900">我的作品</h1>
        <p className="text-xs text-ink-400">发布作品请到画布右上角「发布」</p>
      </div>

      {works.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-ink-200 bg-white py-20 text-center">
          <p className="font-display text-2xl text-brand/40">空空如也！</p>
          <p className="mt-2 text-sm text-ink-400">还没有发布的作品</p>
          <p className="mt-1 text-xs text-ink-300">在画布中成片后可发布</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {works.map((w) => (
            <div
              key={w.id}
              className="group overflow-hidden rounded-xl border border-ink-200 bg-white shadow-soft"
            >
              <div className="flex aspect-video items-center justify-center bg-ink-50">
                {w.coverAssetId ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/works/${w.id}/media?field=cover`}
                    alt={w.title}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="text-3xl text-ink-300">片</span>
                )}
              </div>
              <div className="p-3">
                <div className="flex items-center justify-between">
                  <span className="truncate text-sm font-medium text-ink-800">{w.title}</span>
                  <div className="flex gap-1 opacity-0 transition group-hover:opacity-100">
                    <button
                      onClick={() => togglePublic(w)}
                      className="rounded p-1 hover:bg-ink-50"
                      title={w.isPublic ? "设为私有" : "设为公开"}
                    >
                      {w.isPublic ? (
                        <Globe className="h-3.5 w-3.5 text-brand-500" />
                      ) : (
                        <Lock className="h-3.5 w-3.5 text-ink-400" />
                      )}
                    </button>
                    {w.mp4AssetId && (
                      <a
                        href={`/api/works/${w.id}/media?field=mp4&download=1`}
                        className="rounded p-1 hover:bg-ink-50"
                        title="下载"
                      >
                        <Download className="h-3.5 w-3.5 text-ink-500" />
                      </a>
                    )}
                    <button
                      onClick={() => remove(w.id)}
                      className="rounded p-1 hover:bg-red-50 hover:text-red-600"
                      title="删除"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-ink-500" />
                    </button>
                  </div>
                </div>
                <div className="mt-0.5 text-xs text-ink-400">
                  {w._count.favorites} 收藏 · {new Date(w.createdAt).toLocaleDateString()}
                </div>
                <div className="mt-2 flex flex-wrap gap-2 text-xs">
                  {w.canvasId && (
                    <Link
                      href={`/canvas/${w.canvasId}`}
                      className="flex items-center gap-1 rounded border border-ink-200 px-2 py-1 text-ink-600 hover:border-brand hover:text-brand"
                      title="查看并继续编辑作品画布"
                    >
                      <LayoutGrid className="h-3.5 w-3.5" /> 查看画布
                    </Link>
                  )}
                  <button
                    onClick={() => setDetail(w)}
                    className="flex items-center gap-1 rounded border border-ink-200 px-2 py-1 text-ink-600 hover:border-brand hover:text-brand"
                  >
                    <Eye className="h-3.5 w-3.5" /> 详情
                  </button>
                  <button
                    onClick={() => setEditing(w)}
                    className="flex items-center gap-1 rounded border border-ink-200 px-2 py-1 text-ink-600 hover:border-brand hover:text-brand"
                  >
                    <Pencil className="h-3.5 w-3.5" /> 编辑
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {editing && (
        <WorkEditDialog
          work={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
      {detail && (
        <WorkDetailDialog
          work={{
            id: detail.id,
            title: detail.title,
            description: detail.description,
            coverAssetId: detail.coverAssetId,
            mp4AssetId: detail.mp4AssetId,
            createdAt: detail.createdAt,
            author: detail.user.account,
            favorites: detail._count.favorites,
          }}
          onClose={() => setDetail(null)}
        />
      )}
    </div>
  );
}
