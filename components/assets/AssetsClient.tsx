"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Upload,
  Search,
  Trash2,
  Download,
  FolderPlus,
  Image as ImageIcon,
  Video,
  AudioLines,
  FileText,
  X,
  Pencil,
  Maximize2,
} from "lucide-react";
import { MediaLightbox, type MediaPreviewItem } from "@/components/MediaLightbox";

type Category = { id: string; name: string };
type Asset = {
  id: string;
  name: string;
  mimeType: string;
  kind: "IMAGE" | "VIDEO" | "AUDIO" | "TEXT";
  ext: string;
  size: number;
  createdAt: string;
  categories: { category: Category }[];
};

const KINDS = [
  { value: "", label: "全部" },
  { value: "IMAGE", label: "图片" },
  { value: "VIDEO", label: "视频" },
  { value: "AUDIO", label: "音频" },
  { value: "TEXT", label: "文本" },
];

const KIND_LABEL: Record<Asset["kind"], string> = {
  IMAGE: "图片",
  VIDEO: "视频",
  AUDIO: "音频",
  TEXT: "文本",
};

function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("zh-CN", { hour12: false });
}

function KindIcon({ kind }: { kind: Asset["kind"] }) {
  if (kind === "IMAGE") return <ImageIcon className="h-5 w-5 text-ink-400" />;
  if (kind === "VIDEO") return <Video className="h-5 w-5 text-ink-400" />;
  if (kind === "AUDIO") return <AudioLines className="h-5 w-5 text-ink-400" />;
  return <FileText className="h-5 w-5 text-ink-400" />;
}

export function AssetsClient() {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [loading, setLoading] = useState(true);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [newCat, setNewCat] = useState("");
  const [detail, setDetail] = useState<Asset | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadCategories = useCallback(async () => {
    const res = await fetch("/api/categories");
    if (res.ok) {
      const data = await res.json();
      setCategories(data.categories);
    }
  }, []);

  const loadAssets = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (kind) params.set("kind", kind);
    if (categoryId) params.set("categoryId", categoryId);
    const res = await fetch(`/api/assets?${params.toString()}`);
    if (res.ok) {
      const data = await res.json();
      setAssets(data.assets);
    }
    setLoading(false);
  }, [search, kind, categoryId]);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  useEffect(() => {
    const t = setTimeout(loadAssets, 150);
    return () => clearTimeout(t);
  }, [loadAssets]);

  async function addCategory() {
    const name = newCat.trim();
    if (!name) return;
    const res = await fetch("/api/categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    if (res.ok) {
      setNewCat("");
      await loadCategories();
    }
  }

  async function doDelete(id: string) {
    if (!confirm("确定删除该资产？")) return;
    const res = await fetch(`/api/assets/${id}`, { method: "DELETE" });
    if (res.ok) {
      setDetail(null);
      await loadAssets();
    }
  }

  return (
    <div className="mx-auto max-w-6xl">
      {/* 工具栏 */}
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索资产"
            className="w-56 rounded-lg border border-ink-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
          />
        </div>

        <div className="flex overflow-hidden rounded-lg border border-ink-200">
          {KINDS.map((k) => (
            <button
              key={k.value}
              onClick={() => setKind(k.value)}
              className={`px-3 py-2 text-sm transition ${
                kind === k.value
                  ? "bg-brand text-white"
                  : "bg-white text-ink-600 hover:bg-ink-50"
              }`}
            >
              {k.label}
            </button>
          ))}
        </div>

        <select
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          className="rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm outline-none focus:border-brand"
        >
          <option value="">全部分类</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-1 rounded-lg border border-ink-200 bg-white px-2">
          <input
            value={newCat}
            onChange={(e) => setNewCat(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addCategory()}
            placeholder="新建分类"
            className="w-28 bg-transparent py-2 text-sm outline-none"
          />
          <button
            onClick={addCategory}
            className="text-ink-400 transition hover:text-brand"
            title="新建分类"
          >
            <FolderPlus className="h-4 w-4" />
          </button>
        </div>

        <button
          onClick={() => setUploadOpen(true)}
          className="ml-auto flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-600"
        >
          <Upload className="h-4 w-4" />
          上传资产
        </button>
      </div>

      {/* 资产网格 */}
      {loading ? (
        <div className="py-20 text-center text-sm text-ink-400">加载中…</div>
      ) : assets.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-ink-200 bg-white py-20 text-center">
          <p className="font-display text-2xl text-brand/40">空空如也！</p>
          <p className="mt-2 text-sm text-ink-400">暂无资产</p>
          <p className="mt-1 text-xs text-ink-300">
            支持 jpg / jpeg / png / webp / mp4 / mp3 / txt / srt，单文件 ≤ 200MB
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {assets.map((a) => (
            <div
              key={a.id}
              onClick={() => setDetail(a)}
              className="group cursor-pointer overflow-hidden rounded-xl border border-ink-200 bg-white shadow-soft transition hover:border-brand/50 hover:shadow-md"
              title="查看详情"
            >
              <div className="flex aspect-video items-center justify-center bg-ink-50">
                {a.kind === "IMAGE" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/files/${a.id}`}
                    alt={a.name}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <KindIcon kind={a.kind} />
                )}
              </div>
              <div className="p-3">
                <div className="truncate text-sm font-medium text-ink-800" title={a.name}>
                  {a.name}
                </div>
                <div className="mt-0.5 flex items-center justify-between text-xs text-ink-400">
                  <span>
                    {KIND_LABEL[a.kind]} · {fmtSize(a.size)}
                  </span>
                  <div className="flex gap-1 opacity-0 transition group-hover:opacity-100">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setDetail(a);
                      }}
                      className="rounded p-1 hover:bg-ink-50"
                      title="重命名"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <a
                      href={`/api/assets/${a.id}/download`}
                      onClick={(e) => e.stopPropagation()}
                      className="rounded p-1 hover:bg-ink-50"
                      title="下载"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </a>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        doDelete(a.id);
                      }}
                      className="rounded p-1 hover:bg-red-50 hover:text-red-600"
                      title="删除"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                {a.categories.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {a.categories.map((c) => (
                      <span
                        key={c.category.id}
                        className="rounded bg-brand-50 px-1.5 py-0.5 text-[10px] text-brand-600"
                      >
                        {c.category.name}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {uploadOpen && (
        <UploadDialog
          categories={categories}
          onClose={() => setUploadOpen(false)}
          onDone={() => {
            setUploadOpen(false);
            loadAssets();
          }}
        />
      )}

      {detail && (
        <AssetDetailModal
          asset={detail}
          onClose={() => setDetail(null)}
          onRenamed={(updated) => {
            setDetail(updated);
            loadAssets();
          }}
          onDeleted={() => {
            setDetail(null);
            loadAssets();
          }}
        />
      )}
    </div>
  );
}

function AssetDetailModal({
  asset,
  onClose,
  onRenamed,
  onDeleted,
}: {
  asset: Asset;
  onClose: () => void;
  onRenamed: (updated: Asset) => void;
  onDeleted: () => void;
}) {
  const [name, setName] = useState(asset.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [savedMsg, setSavedMsg] = useState("");
  const [textContent, setTextContent] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState<MediaPreviewItem | null>(null);

  // 文本资产：读取内容用于预览
  useEffect(() => {
    if (asset.kind !== "TEXT") return;
    fetch(`/api/files/${asset.id}`)
      .then((r) => (r.ok ? r.text() : null))
      .then((t) => setTextContent(t))
      .catch(() => setTextContent(null));
  }, [asset.id, asset.kind]);

  async function saveName() {
    const trimmed = name.trim();
    if (!trimmed) {
      setError("名称不能为空");
      return;
    }
    if (trimmed === asset.name) {
      setSavedMsg("名称未变化");
      setTimeout(() => setSavedMsg(""), 1500);
      return;
    }
    setBusy(true);
    setError("");
    setSavedMsg("");
    try {
      const res = await fetch(`/api/assets/${asset.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "重命名失败");
      onRenamed(d.asset as Asset);
      setSavedMsg("已保存");
      setTimeout(() => setSavedMsg(""), 1500);
    } catch (e) {
      setError(e instanceof Error ? e.message : "重命名失败");
    } finally {
      setBusy(false);
    }
  }

  async function doDelete() {
    if (!confirm("确定删除该资产？")) return;
    const res = await fetch(`/api/assets/${asset.id}`, { method: "DELETE" });
    if (res.ok) onDeleted();
  }

  function openFullscreen() {
    if (asset.kind === "TEXT") {
      setFullscreen({ kind: "TEXT", text: textContent ?? "" });
    } else {
      setFullscreen({ kind: asset.kind, assetId: asset.id, title: asset.name });
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-soft"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-ink-200 px-6 py-4">
          <h2 className="text-base font-semibold text-ink-900">资产详情</h2>
          <button onClick={onClose} className="text-ink-400 hover:text-ink-700">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-4">
          {/* 预览 */}
          <div className="relative flex min-h-[160px] items-center justify-center rounded-xl bg-ink-50 p-3">
            {asset.kind === "IMAGE" && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/api/files/${asset.id}`}
                alt={asset.name}
                className="max-h-72 w-full rounded-lg object-contain"
              />
            )}
            {asset.kind === "VIDEO" && (
              // eslint-disable-next-line jsx-a11y/media-has-caption
              <video
                src={`/api/files/${asset.id}`}
                controls
                className="max-h-72 w-full rounded-lg"
              />
            )}
            {asset.kind === "AUDIO" && (
              <div className="flex w-full max-w-md flex-col items-center gap-3">
                <AudioLines className="h-12 w-12 text-ink-300" />
                {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
                <audio src={`/api/files/${asset.id}`} controls className="w-full" />
              </div>
            )}
            {asset.kind === "TEXT" && (
              <pre className="max-h-72 w-full overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-white p-3 text-xs leading-relaxed text-ink-700">
                {textContent ?? "加载中…"}
              </pre>
            )}
            <button
              onClick={openFullscreen}
              className="absolute right-3 top-3 flex items-center gap-1 rounded bg-black/50 px-2 py-1 text-[11px] text-white transition hover:bg-black/70"
              title="全屏查看"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              全屏
            </button>
          </div>

          {/* 名称（可重命名） */}
          <div className="mt-4">
            <div className="mb-1.5 text-xs font-medium text-ink-500">名称</div>
            <div className="flex items-center gap-2">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && saveName()}
                placeholder="资产名称"
                className="flex-1 rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
              />
              <button
                onClick={saveName}
                disabled={busy}
                className="shrink-0 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-600 disabled:opacity-50"
              >
                {busy ? "保存中…" : "重命名"}
              </button>
            </div>
            {savedMsg && (
              <div className="mt-1.5 text-xs text-emerald-600">{savedMsg}</div>
            )}
            {error && (
              <div className="mt-1.5 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">
                {error}
              </div>
            )}
          </div>

          {/* 元信息 */}
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <MetaItem label="类型" value={KIND_LABEL[asset.kind]} />
            <MetaItem label="大小" value={fmtSize(asset.size)} />
            <MetaItem label="格式" value={asset.ext.toUpperCase()} />
            <MetaItem label="创建时间" value={fmtDate(asset.createdAt)} />
          </div>

          {asset.categories.length > 0 && (
            <div className="mt-3">
              <div className="mb-1.5 text-xs font-medium text-ink-500">分类</div>
              <div className="flex flex-wrap gap-1.5">
                {asset.categories.map((c) => (
                  <span
                    key={c.category.id}
                    className="rounded bg-brand-50 px-2 py-0.5 text-xs text-brand-600"
                  >
                    {c.category.name}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-ink-200 px-6 py-4">
          <button
            onClick={doDelete}
            className="flex items-center gap-1.5 rounded-lg border border-red-200 px-4 py-2 text-sm text-red-600 transition hover:bg-red-50"
          >
            <Trash2 className="h-4 w-4" />
            删除
          </button>
          <a
            href={`/api/assets/${asset.id}/download`}
            className="flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-600"
          >
            <Download className="h-4 w-4" />
            下载
          </a>
        </div>
      </div>

      {fullscreen && (
        <MediaLightbox item={fullscreen} onClose={() => setFullscreen(null)} />
      )}
    </div>
  );
}

function MetaItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-ink-100 bg-ink-50 px-3 py-2">
      <div className="text-[10px] text-ink-400">{label}</div>
      <div className="mt-0.5 truncate text-sm text-ink-700" title={value}>
        {value}
      </div>
    </div>
  );
}

function UploadDialog({
  categories,
  onClose,
  onDone,
}: {
  categories: Category[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [catIds, setCatIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function toggleCat(id: string) {
    setCatIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  async function upload() {
    if (files.length === 0) {
      setError("请选择文件");
      return;
    }
    setBusy(true);
    setError("");
    try {
      for (const file of files) {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("categoryIds", JSON.stringify(catIds));
        const res = await fetch("/api/assets", { method: "POST", body: fd });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error || "上传失败");
        }
      }
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "上传失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-soft">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold text-ink-900">上传资产</h2>
          <button onClick={onClose} className="text-ink-400 hover:text-ink-700">
            <X className="h-5 w-5" />
          </button>
        </div>

        <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-ink-300 bg-ink-50 py-8 transition hover:border-brand">
          <Upload className="mb-2 h-6 w-6 text-ink-400" />
          <span className="text-sm text-ink-600">点击选择文件（可多选）</span>
          <span className="mt-1 text-xs text-ink-400">
            jpg/jpeg/png/webp/mp4/mp3/txt/srt · ≤200MB
          </span>
          <input
            type="file"
            multiple
            className="hidden"
            onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
          />
        </label>

        {files.length > 0 && (
          <div className="mt-3 max-h-24 overflow-auto rounded-lg border border-ink-200 p-2 text-xs text-ink-600">
            {files.map((f, i) => (
              <div key={i} className="truncate">
                {f.name}（{fmtSize(f.size)}）
              </div>
            ))}
          </div>
        )}

        {categories.length > 0 && (
          <div className="mt-3">
            <div className="mb-1.5 text-xs font-medium text-ink-500">
              加入分类（可多选）
            </div>
            <div className="flex flex-wrap gap-1.5">
              {categories.map((c) => (
                <button
                  key={c.id}
                  onClick={() => toggleCat(c.id)}
                  className={`rounded-full px-2.5 py-1 text-xs transition ${
                    catIds.includes(c.id)
                      ? "bg-brand text-white"
                      : "bg-ink-100 text-ink-600 hover:bg-ink-200"
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>
          </div>
        )}

        {error && (
          <div className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">
            {error}
          </div>
        )}

        <button
          onClick={upload}
          disabled={busy}
          className="mt-4 w-full rounded-lg bg-brand py-2.5 text-sm font-medium text-white transition hover:bg-brand-600 disabled:opacity-50"
        >
          {busy ? "上传中…" : "上传"}
        </button>
      </div>
    </div>
  );
}
