"use client";

import { useEffect, useRef, useState } from "react";
import { X, Upload } from "lucide-react";

type Asset = { id: string; name: string };
type CanvasVideo = { id: string; name: string };

export type EditableWork = {
  id: string;
  canvasId: string | null;
  title: string;
  description: string;
  coverAssetId: string | null;
  mp4AssetId: string | null;
};

// 编辑作品：修改名称、简介、封面（资产库选 + 本地上传）、成片视频（资产库选 + 画布视频节点 + 本地上传）。
export function WorkEditDialog({
  work,
  onClose,
  onSaved,
}: {
  work: EditableWork;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(work.title);
  const [description, setDescription] = useState(work.description);
  const [coverAssetId, setCoverAssetId] = useState(work.coverAssetId ?? "");
  const [mp4AssetId, setMp4AssetId] = useState(work.mp4AssetId ?? "");
  const [images, setImages] = useState<Asset[]>([]);
  const [videos, setVideos] = useState<Asset[]>([]);
  const [canvasVideos, setCanvasVideos] = useState<CanvasVideo[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const coverInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch("/api/assets?kind=IMAGE")
      .then((r) => r.json())
      .then((d) => setImages(d.assets ?? []));
    fetch("/api/assets?kind=VIDEO")
      .then((r) => r.json())
      .then((d) => setVideos(d.assets ?? []));
    if (work.canvasId) {
      fetch(`/api/canvases/${work.canvasId}`)
        .then((r) => r.json())
        .then((d) => {
          const nodes = (d.nodes ?? []) as { type: string; data?: { resultAssetId?: string; label?: string } }[];
          const vids = nodes
            .filter((n) => n.type === "VIDEO" && n.data?.resultAssetId)
            .map((n) => ({ id: n.data!.resultAssetId!, name: n.data!.label || "视频节点" }));
          setCanvasVideos(vids);
        })
        .catch(() => {});
    }
  }, [work.canvasId]);

  async function upload(file: File): Promise<string> {
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/assets", { method: "POST", body: fd });
    const d = await res.json();
    if (!res.ok) throw new Error(d.error || "上传失败");
    return d.asset.id as string;
  }

  async function onCoverUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setError("");
    setBusy(true);
    try {
      const id = await upload(f);
      setCoverAssetId(id);
      setImages((s) => [...s, { id, name: f.name }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "上传失败");
    } finally {
      setBusy(false);
    }
  }

  async function onVideoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setError("");
    setBusy(true);
    try {
      const id = await upload(f);
      setMp4AssetId(id);
      setVideos((s) => [...s, { id, name: f.name }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "上传失败");
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!title.trim()) {
      setError("请输入作品名称");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/works/${work.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          coverAssetId: coverAssetId || null,
          mp4AssetId: mp4AssetId || null,
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "保存失败");
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-soft">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold text-ink-900">编辑作品</h2>
          <button onClick={onClose} className="text-ink-400 hover:text-ink-700">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <div className="mb-1 text-xs text-ink-500">作品名称</div>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="作品名称"
              className="w-full rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm outline-none focus:border-brand"
            />
          </div>
          <div>
            <div className="mb-1 text-xs text-ink-500">作品简介</div>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="作品简介"
              rows={3}
              className="w-full resize-none rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm outline-none focus:border-brand"
            />
          </div>

          <div>
            <div className="mb-1 text-xs text-ink-500">封面</div>
            <div className="flex gap-2">
              <select
                value={coverAssetId}
                onChange={(e) => setCoverAssetId(e.target.value)}
                className="flex-1 rounded-lg border border-ink-200 bg-ink-50 px-2 py-2 text-sm outline-none"
              >
                <option value="">封面（不指定）</option>
                {images.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              <button
                onClick={() => coverInput.current?.click()}
                className="flex items-center gap-1 rounded-lg border border-ink-200 px-3 py-2 text-sm text-ink-600 hover:bg-ink-50"
                title="上传封面"
              >
                <Upload className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div>
            <div className="mb-1 text-xs text-ink-500">成片视频</div>
            <div className="flex gap-2">
              <select
                value={mp4AssetId}
                onChange={(e) => setMp4AssetId(e.target.value)}
                className="flex-1 rounded-lg border border-ink-200 bg-ink-50 px-2 py-2 text-sm outline-none"
              >
                <option value="">成片视频（不指定）</option>
                <optgroup label="资产库视频">
                  {videos.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </optgroup>
                {canvasVideos.length > 0 && (
                  <optgroup label="画布视频节点">
                    {canvasVideos.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
              <button
                onClick={() => videoInput.current?.click()}
                className="flex items-center gap-1 rounded-lg border border-ink-200 px-3 py-2 text-sm text-ink-600 hover:bg-ink-50"
                title="上传视频"
              >
                <Upload className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {error && (
          <div className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</div>
        )}

        <button
          onClick={save}
          disabled={busy}
          className="mt-4 w-full rounded-lg bg-brand py-2.5 text-sm font-medium text-white transition hover:bg-brand-600 disabled:opacity-50"
        >
          {busy ? "保存中…" : "保存"}
        </button>

        <input
          ref={coverInput}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={onCoverUpload}
        />
        <input
          ref={videoInput}
          type="file"
          accept="video/*"
          className="hidden"
          onChange={onVideoUpload}
        />
      </div>
    </div>
  );
}
