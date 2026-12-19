"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Heart, Download, Eye } from "lucide-react";
import { WorkDetailDialog } from "./WorkDetailDialog";

type Work = {
  id: string;
  title: string;
  description: string;
  coverAssetId: string | null;
  mp4AssetId: string | null;
  createdAt: string;
  user: { account: string };
  _count: { favorites: number };
};

export function PlazaClient() {
  const [works, setWorks] = useState<Work[]>([]);
  const [sort, setSort] = useState<"hot" | "latest">("hot");
  const [favs, setFavs] = useState<Record<string, boolean>>({});
  const [authed, setAuthed] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/me")
      .then((r) => r.json())
      .then((d) => setAuthed(!!d.user))
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetch(`/api/works?sort=${sort}`)
      .then((r) => r.json())
      .then((d) => setWorks(d.works ?? []));
  }, [sort]);

  async function toggleFav(id: string) {
    const res = await fetch(`/api/works/${id}/favorite`, { method: "POST" });
    if (res.ok) {
      const d = await res.json();
      setFavs((f) => ({ ...f, [id]: d.favorited }));
      fetch(`/api/works?sort=${sort}`)
        .then((r) => r.json())
        .then((d) => setWorks(d.works ?? []));
    }
  }

  const detail = detailId ? works.find((w) => w.id === detailId) : undefined;

  return (
    <section>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-ink-900">更多推荐</h2>
        <div className="flex gap-1 text-sm">
          <button
            onClick={() => setSort("hot")}
            className={`rounded px-2 py-1 ${sort === "hot" ? "bg-brand-50 text-brand-600" : "text-ink-500"}`}
          >
            热门
          </button>
          <button
            onClick={() => setSort("latest")}
            className={`rounded px-2 py-1 ${sort === "latest" ? "bg-brand-50 text-brand-600" : "text-ink-500"}`}
          >
            最新
          </button>
        </div>
      </div>

      {works.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-ink-200 bg-white py-16 text-center">
          <p className="font-display text-2xl text-brand/40">空空如也！</p>
          <p className="mt-2 text-sm text-ink-400">暂无公开作品</p>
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
                  <Eye className="h-8 w-8 text-ink-300" />
                )}
              </div>
              <div className="p-3">
                <div className="truncate text-sm font-medium text-ink-800">{w.title}</div>
                <div className="mt-0.5 text-xs text-ink-400">@{w.user.account}</div>
                <div className="mt-2 flex items-center gap-3 text-xs text-ink-500">
                  {authed ? (
                    <button
                      onClick={() => toggleFav(w.id)}
                      className={`flex items-center gap-1 ${favs[w.id] ? "text-rose-500" : "hover:text-rose-500"}`}
                    >
                      <Heart className={`h-3.5 w-3.5 ${favs[w.id] ? "fill-rose-500" : ""}`} />
                      {w._count.favorites}
                    </button>
                  ) : (
                    <Link href="/login" className="flex items-center gap-1 hover:text-rose-500" title="登录后收藏">
                      <Heart className="h-3.5 w-3.5" />
                      {w._count.favorites}
                    </Link>
                  )}
                  <button
                    onClick={() => setDetailId(w.id)}
                    className="flex items-center gap-1 hover:text-brand"
                  >
                    <Eye className="h-3.5 w-3.5" /> 详情
                  </button>
                  {w.mp4AssetId &&
                    (authed ? (
                      <a
                        href={`/api/works/${w.id}/media?field=mp4&download=1`}
                        className="flex items-center gap-1 hover:text-brand"
                      >
                        <Download className="h-3.5 w-3.5" /> 下载
                      </a>
                    ) : (
                      <Link href="/login" className="flex items-center gap-1 hover:text-brand" title="登录后下载">
                        <Download className="h-3.5 w-3.5" /> 下载
                      </Link>
                    ))}
                </div>
              </div>
            </div>
          ))}
        </div>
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
            favorited: !!favs[detail.id],
          }}
          showFavorite={authed}
          onClose={() => setDetailId(null)}
          onToggleFavorite={() => toggleFav(detail.id)}
        />
      )}
    </section>
  );
}
