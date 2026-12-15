"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, Trash2, Download, Pencil, Globe, Lock } from "lucide-react";
import { PublishDialog } from "./PublishDialog";

type Work = {
  id: string;
  title: string;
  description: string;
  isPublic: boolean;
  status: string;
  coverAssetId: string | null;
  mp4AssetId: string | null;
  createdAt: string;
  _count: { favorites: number };
};

export function WorksClient() {
  const [works, setWorks] = useState<Work[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [renaming, setRenaming] = useState<Work | null>(null);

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

  async function rename(id: string, title: string) {
    await fetch(`/api/works/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title }),
    });
    setRenaming(null);
    await load();
  }

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-5 flex items-center justify-between">
        <h1 className="text-lg font-semibold text-ink-900">我的作品</h1>
        <button
          onClick={() => setPublishing(true)}
          className="flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-600"
        >
          <Plus className="h-4 w-4" /> 发布作品
        </button>
      </div>

      {works.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-ink-200 bg-white py-20 text-center">
          <p className="text-sm text-ink-400">还没有发布的作品</p>
          <p className="mt-1 text-xs text-ink-300">在画布中成片后可在此发布</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {works.map((w) => (
            <div key={w.id} className="group overflow-hidden rounded-xl border border-ink-200 bg-white shadow-soft">
              <div className="flex aspect-video items-center justify-center bg-ink-50">
                {w.coverAssetId ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/files/${w.coverAssetId}`}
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
                    <button
                      onClick={() => setRenaming(w)}
                      className="rounded p-1 hover:bg-ink-50"
                      title="编辑"
                    >
                      <Pencil className="h-3.5 w-3.5 text-ink-500" />
                    </button>
                    {w.mp4AssetId && (
                      <a
                        href={`/api/assets/${w.mp4AssetId}/download`}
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
              </div>
            </div>
          ))}
        </div>
      )}

      {publishing && (
        <PublishDialog
          onClose={() => setPublishing(false)}
          onPublished={() => {
            setPublishing(false);
            load();
          }}
        />
      )}

      {renaming && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-soft">
            <h2 className="mb-4 text-base font-semibold text-ink-900">编辑名称</h2>
            <input
              value={renaming.title}
              onChange={(e) => setRenaming({ ...renaming, title: e.target.value })}
              className="w-full rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm outline-none focus:border-brand"
            />
            <button
              onClick={() => rename(renaming.id, renaming.title)}
              className="mt-4 w-full rounded-lg bg-brand py-2.5 text-sm font-medium text-white hover:bg-brand-600"
            >
              保存
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
