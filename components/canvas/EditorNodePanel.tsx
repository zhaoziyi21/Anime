"use client";

import { useEffect, useState } from "react";
import {
  X,
  Plus,
  Trash2,
  Film,
  Download,
  Music,
  Mic,
  Volume2,
} from "lucide-react";
import type { CanvasRFNode } from "@/lib/canvasTypes";
import { randomUUID } from "@/lib/uuid";

// 剪辑器节点：多轨时间线（V 视频 / A1 对白 / A2 BGM / A3 音效）。
// 数据存于 node.data.editor，导出走 /api/export（后端 ffmpeg 多轨合成）。

type Asset = { id: string; name: string; kind: "IMAGE" | "VIDEO" | "AUDIO" | "TEXT" };

type EditorClip = {
  id: string;
  assetId: string;
  name: string;
  kind: "image" | "video";
  duration: number;
  transition: "none" | "fade" | "black";
  subtitle: string;
  voiceAssetId?: string;
  sfxAssetId?: string;
};

type EditorBgm = {
  id: string;
  assetId: string;
  name: string;
  volume: number;
  loop: boolean;
  fadeIn: number;
  fadeOut: number;
};

type EditorData = { clips: EditorClip[]; bgm: EditorBgm[] };

const DEFAULT_DATA: EditorData = { clips: [], bgm: [] };

async function pollJob(jobId: string) {
  for (;;) {
    const res = await fetch(`/api/jobs/${jobId}`);
    const d = await res.json();
    const job = d.job;
    if (!job) throw new Error("任务不存在");
    if (job.status === "SUCCESS") return job;
    if (job.status === "FAILED" || job.status === "CANCELLED") {
      throw new Error(job.error || "导出失败");
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

export function EditorNodePanel({
  node,
  onClose,
  onChange,
  onDelete,
}: {
  node: CanvasRFNode;
  onClose: () => void;
  onChange: (patch: Record<string, unknown>) => void;
  onDelete: () => void;
}) {
  const [data, setData] = useState<EditorData>(
    (node.data.editor as EditorData) ?? DEFAULT_DATA,
  );
  const [assets, setAssets] = useState<Asset[]>([]);
  const [exporting, setExporting] = useState(false);
  const [exportAssetId, setExportAssetId] = useState<string | null>(null);
  const [zipAssetId, setZipAssetId] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/assets")
      .then((r) => r.json())
      .then((d) => setAssets(d.assets ?? []));
  }, []);

  const persist = (next: EditorData) => {
    setData(next);
    onChange({ editor: next });
  };

  const videos = assets.filter((a) => a.kind === "IMAGE" || a.kind === "VIDEO");
  const audios = assets.filter((a) => a.kind === "AUDIO");

  function addClip(asset: Asset) {
    const clip: EditorClip = {
      id: randomUUID(),
      assetId: asset.id,
      name: asset.name,
      kind: asset.kind === "VIDEO" ? "video" : "image",
      duration: 5,
      transition: "none",
      subtitle: "",
    };
    persist({ ...data, clips: [...data.clips, clip] });
  }

  function patchClip(id: string, patch: Partial<EditorClip>) {
    persist({
      ...data,
      clips: data.clips.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    });
  }

  function removeClip(id: string) {
    persist({ ...data, clips: data.clips.filter((c) => c.id !== id) });
  }

  function addBgm(asset: Asset) {
    persist({
      ...data,
      bgm: [...data.bgm, { id: randomUUID(), assetId: asset.id, name: asset.name, volume: 0.6, loop: false, fadeIn: 0, fadeOut: 0 }],
    });
  }

  function patchBgm(id: string, patch: Partial<EditorBgm>) {
    persist({
      ...data,
      bgm: data.bgm.map((b) => (b.id === id ? { ...b, ...patch } : b)),
    });
  }

  function removeBgm(id: string) {
    persist({ ...data, bgm: data.bgm.filter((b) => b.id !== id) });
  }

  async function doExport() {
    if (!data.clips.length) {
      setError("请先添加视频片段");
      return;
    }
    setExporting(true);
    setError("");
    setExportAssetId(null);
    setZipAssetId(null);
    try {
      const res = await fetch("/api/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: (node.data.label as string) || "成片",
          clips: data.clips.map((c) => ({
            kind: c.kind,
            assetId: c.assetId,
            duration: c.duration,
            subtitle: c.subtitle || undefined,
            voiceAssetId: c.voiceAssetId || undefined,
            sfxAssetId: c.sfxAssetId || undefined,
            transition: c.transition,
          })),
          bgm: data.bgm.map((b) => ({
            assetId: b.assetId,
            volume: b.volume,
            loop: b.loop,
            fadeIn: b.fadeIn || undefined,
            fadeOut: b.fadeOut || undefined,
          })),
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "导出提交失败");
      onChange({ activeJobId: d.job.id });
      const job = await pollJob(d.job.id);
      setExportAssetId(job.result?.mp4AssetId ?? null);
      setZipAssetId(job.result?.zipAssetId ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "导出失败");
    } finally {
      setExporting(false);
      onChange({ activeJobId: null });
    }
  }

  return (
    <div className="absolute inset-x-0 bottom-0 z-10 flex max-h-[72vh] flex-col border-t border-ink-200 bg-white shadow-soft">
      <div className="flex items-center justify-between border-b border-ink-200 px-4 py-2">
        <span className="text-sm font-medium text-ink-800">剪辑器 · 多轨时间线</span>
        <div className="flex items-center gap-2">
          {exportAssetId ? (
            <>
              <a
                href={`/api/assets/${exportAssetId}/download`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
              >
                <Download className="h-3.5 w-3.5" /> 下载 mp4
              </a>
              {zipAssetId && (
                <a
                  href={`/api/assets/${zipAssetId}/download`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-50 px-3 py-1.5 text-xs font-medium text-sky-700 hover:bg-sky-100"
                >
                  <Download className="h-3.5 w-3.5" /> 下载 zip
                </a>
              )}
            </>
          ) : (
            <button
              onClick={doExport}
              disabled={exporting || !data.clips.length}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-xs font-medium text-white transition hover:bg-brand-600 disabled:opacity-50"
            >
              <Film className="h-3.5 w-3.5" />
              {exporting ? "导出中…" : "导出成片"}
            </button>
          )}
          <button onClick={onClose} className="text-ink-400 hover:text-ink-700">
            <X className="h-4 w-4" />
          </button>
          <button
            onClick={onDelete}
            className="rounded p-1 text-ink-400 transition hover:bg-red-50 hover:text-red-600"
            title="删除节点"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {error && (
        <div className="border-b border-ink-200 bg-red-50 px-4 py-2 text-sm text-red-600">{error}</div>
      )}

      <div className="flex-1 overflow-auto p-4">
        {/* 视频轨 V */}
        <TrackLabel icon={<Film className="h-3.5 w-3.5" />} label="视频轨 V" />
        <div className="space-y-2">
          {data.clips.map((c, i) => (
            <div key={c.id} className="flex items-center gap-2 rounded-lg border border-ink-200 bg-ink-50/50 p-2">
              <span className="w-6 text-center text-xs text-ink-400">{i + 1}</span>
              <span className="w-32 truncate text-sm text-ink-700">{c.name}</span>
              <label className="flex items-center gap-1 text-xs text-ink-500">
                时长
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={c.duration}
                  onChange={(e) => patchClip(c.id, { duration: parseInt(e.target.value) || 5 })}
                  className="w-14 rounded border border-ink-200 px-1 py-0.5 text-xs"
                />
              </label>
              <select
                value={c.transition}
                onChange={(e) => patchClip(c.id, { transition: e.target.value as EditorClip["transition"] })}
                className="rounded border border-ink-200 px-1 py-0.5 text-xs"
              >
                <option value="none">无转场</option>
                <option value="fade">淡入淡出</option>
                <option value="black">黑场</option>
              </select>
              <AudioPicker
                label={<Mic className="h-3 w-3" />}
                assets={audios}
                value={c.voiceAssetId}
                onChange={(v) => patchClip(c.id, { voiceAssetId: v })}
              />
              <AudioPicker
                label={<Volume2 className="h-3 w-3" />}
                assets={audios}
                value={c.sfxAssetId}
                onChange={(v) => patchClip(c.id, { sfxAssetId: v })}
              />
              <input
                value={c.subtitle}
                onChange={(e) => patchClip(c.id, { subtitle: e.target.value })}
                placeholder="字幕"
                className="w-28 rounded border border-ink-200 px-1.5 py-0.5 text-xs"
              />
              <button
                onClick={() => removeClip(c.id)}
                className="rounded p-1 text-ink-400 hover:bg-red-50 hover:text-red-600"
                title="删除"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          <AssetAdd label="添加片段" assets={videos} onAdd={addClip} />
        </div>

        {/* BGM 轨 A2 */}
        <div className="mt-4">
          <TrackLabel icon={<Music className="h-3.5 w-3.5" />} label="BGM 轨 A2" />
          <div className="space-y-2">
            {data.bgm.map((b) => (
              <div key={b.id} className="flex items-center gap-2 rounded-lg border border-ink-200 bg-ink-50/50 p-2">
                <span className="w-32 truncate text-sm text-ink-700">{b.name}</span>
                <label className="flex items-center gap-1 text-xs text-ink-500">
                  音量
                  <input
                    type="number"
                    min={0}
                    max={1}
                    step={0.1}
                    value={b.volume}
                    onChange={(e) => patchBgm(b.id, { volume: parseFloat(e.target.value) || 0.6 })}
                    className="w-14 rounded border border-ink-200 px-1 py-0.5 text-xs"
                  />
                </label>
                <label className="flex items-center gap-1 text-xs text-ink-500">
                  <input type="checkbox" checked={b.loop} onChange={(e) => patchBgm(b.id, { loop: e.target.checked })} />
                  循环
                </label>
                <label className="flex items-center gap-1 text-xs text-ink-500">
                  淡入
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={b.fadeIn}
                    onChange={(e) => patchBgm(b.id, { fadeIn: parseFloat(e.target.value) || 0 })}
                    className="w-12 rounded border border-ink-200 px-1 py-0.5 text-xs"
                  />
                </label>
                <label className="flex items-center gap-1 text-xs text-ink-500">
                  淡出
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={b.fadeOut}
                    onChange={(e) => patchBgm(b.id, { fadeOut: parseFloat(e.target.value) || 0 })}
                    className="w-12 rounded border border-ink-200 px-1 py-0.5 text-xs"
                  />
                </label>
                <button
                  onClick={() => removeBgm(b.id)}
                  className="rounded p-1 text-ink-400 hover:bg-red-50 hover:text-red-600"
                  title="删除"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
            <AssetAdd label="添加 BGM" assets={audios} onAdd={addBgm} />
          </div>
        </div>
      </div>
    </div>
  );
}

function TrackLabel({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-ink-500">
      {icon}
      {label}
    </div>
  );
}

function AudioPicker({
  label,
  assets,
  value,
  onChange,
}: {
  label: React.ReactNode;
  assets: Asset[];
  value?: string;
  onChange: (v: string | undefined) => void;
}) {
  return (
    <span className="flex items-center gap-1 text-ink-400" title="选择音频">
      {label}
      <select
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value || undefined)}
        className="max-w-[90px] rounded border border-ink-200 px-1 py-0.5 text-[10px]"
      >
        <option value="">—</option>
        {assets.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
    </span>
  );
}

function AssetAdd({
  label,
  assets,
  onAdd,
}: {
  label: string;
  assets: Asset[];
  onAdd: (asset: Asset) => void;
}) {
  const [selected, setSelected] = useState("");
  return (
    <div className="flex items-center gap-2">
      <select
        value={selected}
        onChange={(e) => setSelected(e.target.value)}
        className="flex-1 rounded border border-ink-200 px-2 py-1 text-xs"
      >
        <option value="">选择素材…</option>
        {assets.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
      <button
        onClick={() => {
          const a = assets.find((x) => x.id === selected);
          if (a) {
            onAdd(a);
            setSelected("");
          }
        }}
        disabled={!selected}
        className="flex items-center gap-1 rounded-lg border border-ink-200 px-3 py-1 text-xs text-ink-600 hover:bg-ink-50 disabled:opacity-50"
      >
        <Plus className="h-3 w-3" /> {label}
      </button>
    </div>
  );
}
