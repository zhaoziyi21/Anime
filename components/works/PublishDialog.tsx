"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";

type Asset = { id: string; name: string };

export function PublishDialog({
  canvasId,
  defaultTitle,
  onClose,
  onPublished,
}: {
  canvasId?: string;
  defaultTitle?: string;
  onClose: () => void;
  onPublished: () => void;
}) {
  const [title, setTitle] = useState(defaultTitle ?? "");
  const [description, setDescription] = useState("");
  const [isPublic, setIsPublic] = useState(false);
  const [coverAssetId, setCoverAssetId] = useState("");
  const [mp4AssetId, setMp4AssetId] = useState("");
  const [images, setImages] = useState<Asset[]>([]);
  const [videos, setVideos] = useState<Asset[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/assets?kind=IMAGE")
      .then((r) => r.json())
      .then((d) => setImages(d.assets ?? []));
    fetch("/api/assets?kind=VIDEO&includeHidden=1")
      .then((r) => r.json())
      .then((d) => setVideos(d.assets ?? []));
  }, []);

  async function publish() {
    if (!title.trim()) {
      setError("请输入作品名称");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/works", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          canvasId,
          title: title.trim(),
          description: description.trim(),
          isPublic,
          coverAssetId: coverAssetId || undefined,
          mp4AssetId: mp4AssetId || undefined,
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "发布失败");
      onPublished();
    } catch (e) {
      setError(e instanceof Error ? e.message : "发布失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-soft">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold text-ink-900">发布作品</h2>
          <button onClick={onClose} className="text-ink-400 hover:text-ink-700">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-3">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="作品名称"
            className="w-full rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm outline-none focus:border-brand"
          />
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="作品描述"
            rows={3}
            className="w-full resize-none rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm outline-none focus:border-brand"
          />
          <select
            value={coverAssetId}
            onChange={(e) => setCoverAssetId(e.target.value)}
            className="w-full rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm outline-none"
          >
            <option value="">封面（可选）</option>
            {images.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <select
            value={mp4AssetId}
            onChange={(e) => setMp4AssetId(e.target.value)}
            className="w-full rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm outline-none"
          >
            <option value="">成片视频（可选，导出成片 mp4）</option>
            {videos.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-2 text-sm text-ink-700">
            <input
              type="checkbox"
              checked={isPublic}
              onChange={(e) => setIsPublic(e.target.checked)}
            />
            公开（进入广场，其他用户可浏览）
          </label>
        </div>

        {error && (
          <div className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</div>
        )}

        <button
          onClick={publish}
          disabled={busy}
          className="mt-4 w-full rounded-lg bg-brand py-2.5 text-sm font-medium text-white transition hover:bg-brand-600 disabled:opacity-50"
        >
          {busy ? "发布中…" : "发布"}
        </button>
      </div>
    </div>
  );
}
