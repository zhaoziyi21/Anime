"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  Download,
  Plus,
  Image as ImageIcon,
  Video,
  AudioLines,
  Eye,
} from "lucide-react";
import {
  IMAGE_TEMPLATE_CATEGORIES,
  OTHER_IMAGE_CATEGORY_LABEL,
  imageCategoryLabel,
  type ImageCategoryFilter,
  type ImageTemplateCategory,
} from "@/lib/templateCategories";
import { MediaLightbox, type MediaPreviewItem } from "@/components/MediaLightbox";

type Template = {
  name: string;
  path: string;
  url: string;
  kind: "image" | "video" | "audio";
  category: ImageTemplateCategory | null;
};

type FilterItem = {
  key: ImageCategoryFilter;
  label: string;
  count: number;
};

const PREVIEW_KIND = {
  image: "IMAGE",
  video: "VIDEO",
  audio: "AUDIO",
} as const;

export function LibraryPanel({
  onAdd,
}: {
  onAdd: (asset: { id: string; name: string; kind: string }) => void;
}) {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeCategory, setActiveCategory] =
    useState<ImageCategoryFilter>("all");
  const [preview, setPreview] = useState<MediaPreviewItem | null>(null);
  const [importing, setImporting] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/templates")
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled) setTemplates(d.templates ?? []);
      })
      .catch(() => {
        if (!cancelled) setTemplates([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 各图片分类数量，用于筛选按钮上的计数
  const categoryCounts = useMemo(() => {
    const counts: Record<ImageTemplateCategory, number> = {
      character: 0,
      placeholder: 0,
      background: 0,
      style: 0,
      other: 0,
    };
    for (const t of templates) {
      if (t.kind === "image" && t.category) counts[t.category] += 1;
    }
    return counts;
  }, [templates]);

  const filters = useMemo<FilterItem[]>(() => {
    const list: FilterItem[] = [
      { key: "all", label: "全部", count: templates.length },
      ...IMAGE_TEMPLATE_CATEGORIES.map((c) => ({
        key: c.key,
        label: c.label,
        count: categoryCounts[c.key],
      })),
    ];
    if (categoryCounts.other > 0) {
      list.push({
        key: "other",
        label: OTHER_IMAGE_CATEGORY_LABEL,
        count: categoryCounts.other,
      });
    }
    return list;
  }, [templates.length, categoryCounts]);

  const visibleTemplates = useMemo(() => {
    if (activeCategory === "all") return templates;
    return templates.filter(
      (t) => t.kind === "image" && t.category === activeCategory,
    );
  }, [templates, activeCategory]);

  function templateTitle(t: Template) {
    return t.kind === "image" && t.category
      ? `${t.name} · ${imageCategoryLabel(t.category)}`
      : t.name;
  }

  function openPreview(t: Template) {
    setPreview({
      kind: PREVIEW_KIND[t.kind],
      src: t.url,
      title: templateTitle(t),
    });
  }

  async function importToCanvas(t: Template) {
    if (importing) return;
    setImporting(t.path);
    try {
      const res = await fetch("/api/templates/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: t.path }),
      });
      if (res.ok) {
        const d = await res.json();
        onAdd({ id: d.asset.id, name: d.asset.name, kind: d.asset.kind });
      }
    } finally {
      setImporting(null);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-[220px] items-center justify-center text-sm text-ink-400">
        正在加载素材库…
      </div>
    );
  }

  if (templates.length === 0) {
    return (
      <div className="flex min-h-[220px] flex-col items-center justify-center gap-2 text-center">
        <ImageIcon className="h-8 w-8 text-ink-300" />
        <div className="text-sm text-ink-400">
          官方素材库为空，开发者将模板放入 public/templates 后即可引用/下载
        </div>
      </div>
    );
  }

  const activeLabel =
    activeCategory === "all" ? "全部" : imageCategoryLabel(activeCategory);

  return (
    <>
      {/* 图片分类筛选：四个分类 + 全部（存在未归类图片时追加「其他」） */}
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        {filters.map((f) => (
          <button
            key={f.key}
            type="button"
            aria-pressed={activeCategory === f.key}
            onClick={() => setActiveCategory(f.key)}
            className={`rounded-md border px-3 py-1.5 text-xs leading-4 transition ${
              activeCategory === f.key
                ? "border-brand bg-brand text-white"
                : "border-ink-200 text-ink-500 hover:border-brand hover:text-brand"
            }`}
          >
            {f.label}
            <span className="ml-1.5 opacity-70">{f.count}</span>
          </button>
        ))}
      </div>

      {visibleTemplates.length === 0 ? (
        <div className="flex min-h-[200px] items-center justify-center text-sm text-ink-400">
          「{activeLabel}」分类暂无素材
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 pb-1 sm:grid-cols-3 lg:grid-cols-4">
          {visibleTemplates.map((t) => {
            const Icon =
              t.kind === "image" ? ImageIcon : t.kind === "video" ? Video : AudioLines;
            const title = templateTitle(t);
            return (
              <div
                key={t.path}
                className="group relative flex flex-col overflow-hidden rounded-xl border border-ink-200 bg-ink-100 transition hover:border-brand hover:shadow-soft"
              >
                <button
                  type="button"
                  onClick={() => openPreview(t)}
                  className="relative aspect-square w-full cursor-zoom-in overflow-hidden bg-ink-50 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/60"
                  aria-label={`查看 ${title}`}
                >
                  {t.kind === "image" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={t.url}
                      alt={t.name}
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
                <div className="flex flex-col gap-1.5 border-t border-ink-200 px-2.5 py-2">
                  <button
                    type="button"
                    onClick={() => openPreview(t)}
                    className="min-w-0 text-left focus:outline-none"
                  >
                    <div className="truncate text-xs font-medium text-ink-700" title={title}>
                      {t.name}
                    </div>
                    <div className="mt-0.5 truncate text-[10px] text-ink-400">
                      {t.kind === "image" && t.category
                        ? imageCategoryLabel(t.category)
                        : t.kind === "video"
                          ? "视频"
                          : t.kind === "audio"
                            ? "音频"
                            : "图片"}
                    </div>
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void importToCanvas(t)}
                      disabled={importing === t.path}
                      className="flex flex-1 items-center justify-center gap-1 rounded-md border border-ink-200 bg-ink-50 px-2 py-1.5 text-[11px] text-ink-500 transition hover:border-brand hover:text-brand disabled:cursor-wait disabled:opacity-60"
                      title="引用到画布"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {importing === t.path ? "添加中…" : "添加"}
                    </button>
                    <a
                      href={t.url}
                      download
                      className="shrink-0 rounded-md border border-ink-200 bg-ink-50 p-1.5 text-ink-500 transition hover:border-brand hover:text-brand"
                      title="下载"
                      aria-label={`下载 ${t.name}`}
                    >
                      <Download className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {preview &&
        typeof document !== "undefined" &&
        createPortal(
          <MediaLightbox item={preview} onClose={() => setPreview(null)} />,
          document.body,
        )}
    </>
  );
}
