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
} from "lucide-react";

type Category = { id: string; name: string };
type Asset = {
  id: string;
  name: string;
  mimeType: string;
  kind: "IMAGE" | "VIDEO" | "AUDIO" | "TEXT";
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

function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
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
    if (res.ok) await loadAssets();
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
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-ink-200 bg-white py-20 text-center">
          <p className="text-sm text-ink-400">暂无资产</p>
          <p className="mt-1 text-xs text-ink-300">
            支持 jpg / jpeg / png / webp / mp4 / mp3 / txt / srt，单文件 ≤ 200MB
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {assets.map((a) => (
            <div
              key={a.id}
              className="group overflow-hidden rounded-xl border border-ink-200 bg-white shadow-soft"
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
                  <span>{fmtSize(a.size)}</span>
                  <div className="flex gap-1 opacity-0 transition group-hover:opacity-100">
                    <a
                      href={`/api/assets/${a.id}/download`}
                      className="rounded p-1 hover:bg-ink-50"
                      title="下载"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </a>
                    <button
                      onClick={() => doDelete(a.id)}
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
