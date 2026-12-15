"use client";

import { X, Heart } from "lucide-react";

export type WorkDetail = {
  id: string;
  title: string;
  description: string;
  coverAssetId: string | null;
  mp4AssetId: string | null;
  createdAt: string;
  author?: string;
  favorites?: number;
  favorited?: boolean;
};

// 作品详情弹窗（我的作品 / 更多推荐共用）：展示作品视频、名称、简介、作者、发布时间。
export function WorkDetailDialog({
  work,
  showFavorite = false,
  onClose,
  onToggleFavorite,
}: {
  work: WorkDetail;
  showFavorite?: boolean;
  onClose: () => void;
  onToggleFavorite?: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl bg-white p-5 shadow-soft"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="truncate text-base font-semibold text-ink-900">{work.title}</h2>
          <button onClick={onClose} className="text-ink-400 hover:text-ink-700">
            <X className="h-5 w-5" />
          </button>
        </div>

        {work.mp4AssetId ? (
          // eslint-disable-next-line jsx-a11y/media-has-caption
          <video
            src={`/api/works/${work.id}/media?field=mp4`}
            controls
            className="aspect-video w-full rounded-lg bg-black"
          />
        ) : work.coverAssetId ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`/api/works/${work.id}/media?field=cover`}
            alt={work.title}
            className="aspect-video w-full rounded-lg object-cover"
          />
        ) : null}

        <div className="mt-3">
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink-600">
            {work.description || "暂无简介"}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-400">
            {work.author && <span>作者：{work.author}</span>}
            <span>发布时间：{new Date(work.createdAt).toLocaleString()}</span>
            {typeof work.favorites === "number" && <span>{work.favorites} 收藏</span>}
          </div>
        </div>

        {showFavorite && onToggleFavorite && (
          <button
            onClick={onToggleFavorite}
            className={`mt-3 flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm transition ${
              work.favorited
                ? "border-rose-200 text-rose-500"
                : "border-ink-200 text-ink-600 hover:text-rose-500"
            }`}
          >
            <Heart className={`h-4 w-4 ${work.favorited ? "fill-rose-500" : ""}`} />
            {work.favorited ? "已收藏" : "收藏"}
          </button>
        )}
      </div>
    </div>
  );
}
