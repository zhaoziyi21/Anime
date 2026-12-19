"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  Image as ImageIcon,
  Video,
  AudioLines,
  FileText,
  Eye,
  Plus,
} from "lucide-react";
import { MediaLightbox, type MediaPreviewItem } from "@/components/MediaLightbox";

type AssetKind = "IMAGE" | "VIDEO" | "AUDIO" | "TEXT";
type Asset = { id: string; name: string; kind: AssetKind };

const KIND_ICON = {
  IMAGE: ImageIcon,
  VIDEO: Video,
  AUDIO: AudioLines,
  TEXT: FileText,
};

const KIND_LABEL: Record<AssetKind, string> = {
  IMAGE: "图片",
  VIDEO: "视频",
  AUDIO: "音频",
  TEXT: "文本",
};

export function AssetsPanel({
  onAdd,
}: {
  onAdd: (asset: { id: string; name: string; kind: string }) => void;
}) {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState<MediaPreviewItem | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/assets")
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled) setAssets(d.assets ?? []);
      })
      .catch(() => {
        if (!cancelled) setAssets([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function openPreview(a: Asset) {
    if (a.kind === "TEXT") {
      let text = "";
      try {
        const res = await fetch(`/api/files/${a.id}`);
        text = res.ok ? await res.text() : "";
      } catch {
        text = "";
      }
      setPreview({ kind: "TEXT", text, title: a.name });
      return;
    }
    setPreview({ kind: a.kind, assetId: a.id, title: a.name });
  }

  if (loading) {
    return (
      <div className="flex min-h-[220px] items-center justify-center text-sm text-ink-400">
        正在加载资产…
      </div>
    );
  }

  if (assets.length === 0) {
    return (
      <div className="flex min-h-[220px] flex-col items-center justify-center gap-2 text-center">
        <ImageIcon className="h-8 w-8 text-ink-300" />
        <div className="text-sm text-ink-400">暂无散素材，先到「资产」页上传</div>
      </div>
    );
  }

  return (
    <>
      <div className="grid grid-cols-2 gap-3 pb-1 sm:grid-cols-3 lg:grid-cols-4">
        {assets.map((a) => {
          const Icon = KIND_ICON[a.kind];
          return (
            <div
              key={a.id}
              draggable
              onDragStart={(e) =>
                e.dataTransfer.setData(
                  "application/anime-asset",
                  JSON.stringify({ id: a.id, name: a.name, kind: a.kind }),
                )
              }
              className="group relative flex flex-col overflow-hidden rounded-xl border border-ink-200 bg-ink-100 transition hover:border-brand hover:shadow-soft"
            >
              <button
                type="button"
                onClick={() => void openPreview(a)}
                className="relative aspect-square w-full cursor-zoom-in overflow-hidden bg-ink-50 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/60"
                aria-label={`查看 ${a.name}`}
              >
                {a.kind === "IMAGE" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/files/${a.id}`}
                    alt={a.name}
                    draggable={false}
                    className="h-full w-full object-cover transition duration-200 group-hover:scale-[1.03]"
                  />
                ) : (
                  <span className="flex h-full w-full items-center justify-center">
                    <Icon className="h-12 w-12 text-ink-300" />
                  </span>
                )}
                <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition group-hover:opacity-100">
                  <span className="flex items-center gap-1.5 rounded-full border border-white/30 bg-black/40 px-3 py-1 text-xs text-white">
                    <Eye className="h-3.5 w-3.5" /> 查看
                  </span>
                </span>
              </button>
              <div className="flex items-center justify-between gap-2 border-t border-ink-200 px-2.5 py-2">
                <button
                  type="button"
                  onClick={() => void openPreview(a)}
                  className="min-w-0 flex-1 text-left focus:outline-none"
                >
                  <div className="truncate text-xs font-medium text-ink-700" title={a.name}>
                    {a.name}
                  </div>
                  <div className="mt-0.5 text-[10px] text-ink-400">{KIND_LABEL[a.kind]}</div>
                </button>
                <button
                  type="button"
                  onClick={() => onAdd({ id: a.id, name: a.name, kind: a.kind })}
                  className="shrink-0 rounded-md border border-ink-200 bg-ink-50 p-1.5 text-ink-500 transition hover:border-brand hover:text-brand"
                  title="添加到画布"
                  aria-label={`添加 ${a.name} 到画布`}
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {preview &&
        typeof document !== "undefined" &&
        createPortal(
          <MediaLightbox item={preview} onClose={() => setPreview(null)} />,
          document.body,
        )}
    </>
  );
}
