"use client";

import { useEffect, useRef, useState } from "react";
import { X, Wand2, RefreshCw, Loader2, Trash2, Play, Download, Film, Clapperboard, AudioLines } from "lucide-react";
import type { CanvasRFNode } from "@/lib/canvasTypes";
import {
  normalizeShots,
  storyboardPrompt,
  synthesizePrompt,
  isPromptDirty,
  markPromptSynced,
  linesToText,
  textToLines,
  SHOT_SIZES,
  CAMERA_MOVES,
  type Shot,
} from "@/lib/storyboard";

type Model = { id: string; name: string; capability: string; mock?: boolean };
type Stage = "image" | "video" | "audio";

const EXPORT_RATIOS: Record<string, { width: number; height: number }> = {
  "16:9": { width: 1280, height: 720 },
  "9:16": { width: 720, height: 1280 },
  "1:1": { width: 720, height: 720 },
};

async function pollJob(jobId: string, opts?: { timeoutMs?: number }) {
  const deadline = opts?.timeoutMs ? Date.now() + opts.timeoutMs : 0;
  for (;;) {
    const res = await fetch(`/api/jobs/${jobId}`);
    const d = await res.json();
    const job = d.job;
    if (!job) throw new Error("任务不存在");
    if (job.status === "SUCCESS") return job;
    if (job.status === "FAILED" || job.status === "CANCELLED") {
      throw new Error(job.error || "生成失败");
    }
    if (deadline && Date.now() > deadline) {
      throw new Error("任务超时，请确认 worker 是否运行");
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

// 把画布内资产 ID 转成可访问 URL（mock 不依赖；真实厂商需公网/上传 URL，见 P1-4）
function assetUrl(assetId: string): string {
  if (typeof window === "undefined") return `/api/files/${assetId}`;
  return `${window.location.origin}/api/files/${assetId}`;
}

export function ScriptNodePanel({
  node,
  onClose,
  onChange,
  onSpawnChains,
  onDelete,
}: {
  node: CanvasRFNode;
  onClose: () => void;
  onChange: (patch: Record<string, unknown>) => void;
  onSpawnChains: (shots: { index: number; prompt: string; duration: number; linesText: string }[]) => void;
  onDelete: () => void;
}) {
  const [script, setScript] = useState<string>((node.data.scriptText as string) ?? "");
  const [label, setLabel] = useState<string>((node.data.label as string) ?? "");
  const [shots, setShots] = useState<Shot[]>((node.data.shots as Shot[]) ?? []);
  const shotsRef = useRef<Shot[]>(shots);
  const [scriptModelId, setScriptModelId] = useState<string>((node.data.scriptModelId as string) ?? "");
  const [imageModelId, setImageModelId] = useState<string>((node.data.imageModelId as string) ?? "");
  const [videoModelId, setVideoModelId] = useState<string>((node.data.videoModelId as string) ?? "");
  const [audioModelId, setAudioModelId] = useState<string>((node.data.audioModelId as string) ?? "");
  const [models, setModels] = useState<Model[]>([]);

  // 一致性绑定（同批卡贯穿所有镜头）
  const [bindCards, setBindCards] = useState<Record<string, { id: string; name: string }[]>>({});
  const [bindRole, setBindRole] = useState<string[]>([]);
  const [bindScene, setBindScene] = useState<string[]>([]);
  const [bindItem, setBindItem] = useState<string[]>([]);
  const [bindStyle, setBindStyle] = useState("");
  const [busy, setBusy] = useState(false);
  const [working, setWorking] = useState<{ index: number; stage: Stage } | null>(null);
  const [error, setError] = useState("");
  const [genProgress, setGenProgress] = useState<string>("");
  const [exporting, setExporting] = useState(false);
  const [noSubtitle, setNoSubtitle] = useState((node.data.noSubtitle as boolean) ?? false);
  const [exportRatio, setExportRatio] = useState((node.data.exportRatio as string) ?? "16:9");
  const [exportAssetId, setExportAssetId] = useState<string | null>(null);
  const [zipAssetId, setZipAssetId] = useState<string | null>(null);
  const [exportError, setExportError] = useState("");
  const [syncingIdx, setSyncingIdx] = useState<number | null>(null);

  useEffect(() => {
    fetch("/api/models")
      .then((r) => r.json())
      .then((d) => setModels(d.models ?? []));
  }, []);

  useEffect(() => {
    Promise.all(
      (["ROLE", "SCENE", "ITEM", "STYLE"] as const).map(async (t) => {
        const r = await fetch(`/api/cards?type=${t}`);
        const d = await r.json().catch(() => ({ cards: [] }));
        return [t, d.cards ?? []] as const;
      }),
    ).then((entries) => setBindCards(Object.fromEntries(entries)));
  }, []);

  // 恢复持久化的一致性绑定
  useEffect(() => {
    const b = node.data.bindings as Record<string, unknown> | undefined;
    setBindRole((b?.roleCardIds as string[] | undefined) ?? []);
    setBindScene((b?.sceneCardIds as string[] | undefined) ?? []);
    setBindItem((b?.itemCardIds as string[] | undefined) ?? []);
    setBindStyle((b?.styleCardId as string | undefined) ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node.id]);

  // 绑定变更即持久化（跳过首次挂载，避免用默认值覆盖已存值）
  const bindMounted = useRef(false);
  useEffect(() => {
    if (!bindMounted.current) {
      bindMounted.current = true;
      return;
    }
    onChange({
      bindings: {
        roleCardIds: bindRole,
        sceneCardIds: bindScene,
        itemCardIds: bindItem,
        styleCardId: bindStyle || undefined,
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bindRole, bindScene, bindItem, bindStyle]);

  const textModels = models.filter((m) => m.capability === "text");
  const imageModels = models.filter((m) => m.capability === "image");
  const videoModels = models.filter((m) => m.capability === "video");
  const audioModels = models.filter((m) => m.capability === "audio");

  const bindingsPayload = () => ({
    roleCardIds: bindRole,
    sceneCardIds: bindScene,
    itemCardIds: bindItem,
    styleCardId: bindStyle || undefined,
  });

  async function expandScript() {
    if (!script.trim()) {
      setError("请先输入一句话梗概");
      return;
    }
    if (!scriptModelId) {
      setError("请选择文本模型");
      return;
    }
    setBusy(true);
    setError("");
    setGenProgress("剧本扩写中…");
    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "TEXT",
          modelId: scriptModelId,
          payload: {
            prompt: `把下面这句话扩写成一段完整的分镜剧本（含场景、角色动作、对白/旁白，分段落描述）：\n${script}`,
            maxTokens: 2048,
          },
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "提交失败");
      onChange({ activeJobId: d.job.id });
      const job = await pollJob(d.job.id);
      const expanded = job.result?.text ?? "";
      setScript(expanded);
      onChange({ scriptText: expanded, scriptModelId });
      setGenProgress("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "扩写失败");
      setGenProgress("");
    } finally {
      setBusy(false);
      onChange({ activeJobId: null });
    }
  }

  async function generateStoryboard() {
    if (!script.trim()) {
      setError("请先输入剧本或梗概");
      return;
    }
    if (!scriptModelId) {
      setError("请选择文本模型");
      return;
    }
    setBusy(true);
    setError("");
    setGenProgress("生成分镜中…");
    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "TEXT",
          modelId: scriptModelId,
          payload: { prompt: storyboardPrompt(script), maxTokens: 4096, jsonMode: true },
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "提交失败");
      onChange({ activeJobId: d.job.id });
      const job = await pollJob(d.job.id);
      let parsed: unknown;
      try {
        parsed = JSON.parse(job.result?.text ?? "[]");
      } catch {
        throw new Error("模型未返回有效 JSON，请重试");
      }
      const norm = normalizeShots(parsed);
      setShots(norm);
      onChange({ scriptText: script, scriptModelId, shots: norm });
      if (!node.data.shotChainsSpawned) {
        onChange({ shotChainsSpawned: true });
        onSpawnChains(
          norm.map((s) => ({
            index: s.index,
            prompt: s.finalPrompt || synthesizePrompt(s),
            duration: s.duration,
            linesText: linesToText(s.lines).trim(),
          })),
        );
      }
      setGenProgress("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "生成失败");
      setGenProgress("");
    } finally {
      setBusy(false);
      onChange({ activeJobId: null });
    }
  }

  function persist(next: Shot[], extra?: Record<string, unknown>) {
    shotsRef.current = next;
    setShots(next);
    onChange({ shots: next, ...extra });
  }

  function updateField(index: number, field: keyof Shot, value: unknown) {
    const next = shots.map((s, i) => (i === index ? { ...s, [field]: value } : s));
    persist(next);
  }

  function resync(index: number) {
    setSyncingIdx(index);
    window.setTimeout(() => setSyncingIdx(null), 1600);
    const next = shots.map((s, i) => (i === index ? markPromptSynced({ ...s }) : s));
    persist(next);
  }

  function removeShot(index: number) {
    const next = shots.filter((_, i) => i !== index).map((s, i) => ({ ...s, index: i + 1 }));
    persist(next);
  }

  async function generateShotImage(index: number): Promise<void> {
    if (!imageModelId) throw new Error("请先选择图片模型");
    const shot = shotsRef.current[index];
    if (!shot) return;
    const prompt = shot.finalPrompt || synthesizePrompt(shot);
    setWorking({ index, stage: "image" });
    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "IMAGE",
          modelId: imageModelId,
          payload: { prompt, count: 1, width: 1024, height: 1024 },
          bindings: bindingsPayload(),
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "提交失败");
      onChange({ activeJobId: d.job.id });
      const job = await pollJob(d.job.id);
      const assetId = job.result?.assetId;
      persist(shotsRef.current.map((s, i) => (i === index ? { ...s, imageAssetId: assetId, status: "done" as const } : s)));
    } finally {
      setWorking(null);
      onChange({ activeJobId: null });
    }
  }

  async function generateShotVideo(index: number): Promise<void> {
    if (!videoModelId) throw new Error("请先选择视频模型");
    const shot = shotsRef.current[index];
    if (!shot?.imageAssetId) throw new Error("请先生成该镜画面");
    const prompt = shot.finalPrompt || synthesizePrompt(shot);
    setWorking({ index, stage: "video" });
    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "VIDEO",
          modelId: videoModelId,
          payload: { prompt, seconds: Math.min(shot.duration, 10), firstFrameUrl: assetUrl(shot.imageAssetId) },
          bindings: bindingsPayload(),
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "提交失败");
      onChange({ activeJobId: d.job.id });
      const job = await pollJob(d.job.id);
      const assetId = job.result?.assetId;
      persist(shotsRef.current.map((s, i) => (i === index ? { ...s, videoAssetId: assetId } : s)));
    } finally {
      setWorking(null);
      onChange({ activeJobId: null });
    }
  }

  async function generateShotAudio(index: number): Promise<void> {
    if (!audioModelId) throw new Error("请先选择音频模型");
    const shot = shotsRef.current[index];
    if (!shot) return;
    const text = linesToText(shot.lines).trim();
    if (!text) throw new Error("该镜无对白/旁白");
    setWorking({ index, stage: "audio" });
    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "AUDIO",
          modelId: audioModelId,
          payload: { prompt: text, text, mode: "tts" },
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "提交失败");
      onChange({ activeJobId: d.job.id });
      const job = await pollJob(d.job.id);
      const assetId = job.result?.assetId;
      persist(shotsRef.current.map((s, i) => (i === index ? { ...s, audioAssetId: assetId } : s)));
    } finally {
      setWorking(null);
      onChange({ activeJobId: null });
    }
  }

  async function generateAll() {
    if (!imageModelId) {
      setError("请先选择图片模型");
      return;
    }
    if (!videoModelId) {
      setError("请先选择视频模型：一键成片需要逐镜图生视频，未选视频模型只会得到图片幻灯片");
      return;
    }
    setError("");
    for (let i = 0; i < shots.length; i++) {
      setGenProgress(`第 ${i + 1}/${shots.length} 镜：生图`);
      try {
        await generateShotImage(i);
      } catch (e) {
        setError(e instanceof Error ? e.message : "生图失败");
        break;
      }
      setGenProgress(`第 ${i + 1}/${shots.length} 镜：图生视频`);
      try {
        await generateShotVideo(i);
      } catch (e) {
        setError(e instanceof Error ? e.message : "图生视频失败");
        break;
      }
      if (audioModelId) {
        setGenProgress(`第 ${i + 1}/${shots.length} 镜：配音`);
        try {
          await generateShotAudio(i);
        } catch (e) {
          // 配音失败不阻断后续镜头
        }
      }
    }
    setGenProgress("");
  }

  async function exportVideo() {
    if (!shots.length) {
      setExportError("请先生成分镜");
      return;
    }
    const missing = shots.filter((s) => !s.videoAssetId);
    if (missing.length) {
      setExportError(
        `第 ${missing.map((s) => s.index).join("、")} 镜未生成视频，请先选择视频模型并「图生视频」后再导出`,
      );
      return;
    }
    setExporting(true);
    setExportError("");
    setExportAssetId(null);
    setZipAssetId(null);
    try {
      const clips = shots.map((s) => ({
        kind: "video" as const,
        assetId: s.videoAssetId as string,
        duration: Math.min(s.duration, 10),
      }));
      // 对白按镜次累计起点，映射为独立 A1 对白轨
      let t = 0;
      const voice = shots
        .map((s) => {
          const dur = Math.min(s.duration, 10);
          const start = t;
          t += dur;
          return s.audioAssetId ? { assetId: s.audioAssetId, startTime: start, duration: dur } : null;
        })
        .filter((x): x is { assetId: string; startTime: number; duration: number } => !!x);
      // 分镜字幕：每镜一条字幕，起点按镜次累计
      let st = 0;
      const subtitles = shots
        .map((s) => {
          const dur = Math.min(s.duration, 10);
          const start = st;
          st += dur;
          const text = s.lines.map((l) => l.text).filter(Boolean).join("\n");
          return text ? { startTime: start, duration: dur, text } : null;
        })
        .filter((x): x is { startTime: number; duration: number; text: string } => !!x);
      const res = await fetch("/api/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: (node.data.label as string) || "成片",
          ...(EXPORT_RATIOS[exportRatio] ?? EXPORT_RATIOS["16:9"]),
          clips,
          voice,
          subtitles,
          burnSubtitle: !noSubtitle,
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "导出提交失败");
      onChange({ activeJobId: d.job.id });
      const job = await pollJob(d.job.id);
      setExportAssetId(job.result?.mp4AssetId ?? null);
      setZipAssetId(job.result?.zipAssetId ?? null);
    } catch (e) {
      setExportError(e instanceof Error ? e.message : "导出失败");
    } finally {
      setExporting(false);
      onChange({ activeJobId: null });
    }
  }

  return (
    <div className="absolute inset-x-0 bottom-0 z-10 flex max-h-[72vh] flex-col border-t border-ink-200 bg-white shadow-soft">
      <div className="flex items-center justify-between border-b border-ink-200 px-4 py-2">
        <div className="flex items-center gap-2">
          <input
            value={label}
            onChange={(e) => {
              setLabel(e.target.value);
              onChange({ label: e.target.value });
            }}
            placeholder="节点名称"
            className="w-40 rounded-md border border-ink-200 bg-ink-50 px-2 py-1 text-sm font-medium text-ink-800 outline-none focus:border-brand"
          />
          <span className="text-xs text-ink-400">脚本节点 · 分镜表 · 一键成片</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={onDelete}
            className="rounded p-1 text-ink-400 transition hover:bg-red-50 hover:text-red-600"
            title="删除节点"
          >
            <Trash2 className="h-4 w-4" />
          </button>
          <button onClick={onClose} className="text-ink-400 hover:text-ink-700">
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex gap-3 border-b border-ink-200 p-3">
        <textarea
          value={script}
          onChange={(e) => {
            setScript(e.target.value);
            onChange({ scriptText: e.target.value });
          }}
          placeholder="剧本正文 / 一句话故事梗概 / 角色设定 + 描述"
          rows={4}
          className="flex-1 resize-none rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm outline-none focus:border-brand"
        />
        <div className="flex w-56 flex-col gap-2">
          <select
            value={scriptModelId}
            onChange={(e) => {
              setScriptModelId(e.target.value);
              onChange({ scriptModelId: e.target.value });
            }}
            className="w-full rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm outline-none"
          >
            <option value="">文本模型…</option>
            {textModels.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
                {m.mock ? "（测试）" : ""}
              </option>
            ))}
          </select>
          <button
            onClick={expandScript}
            disabled={busy}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-ink-200 px-3 py-2 text-sm text-ink-600 transition hover:bg-ink-50 disabled:opacity-50"
          >
            <Wand2 className="h-4 w-4" /> 剧本扩写
          </button>
          <button
            onClick={generateStoryboard}
            disabled={busy}
            className="flex items-center justify-center gap-1.5 rounded-lg bg-brand px-3 py-2 text-sm font-medium text-white transition hover:bg-brand-600 disabled:opacity-50"
          >
            <Wand2 className="h-4 w-4" />
            {genProgress || "生成分镜"}
          </button>
        </div>
      </div>

      {error && (
        <div className="border-b border-ink-200 bg-red-50 px-4 py-2 text-sm text-red-600">
          {error}
        </div>
      )}

      {shots.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-200 px-4 py-2">
            <span className="text-xs text-ink-500">共 {shots.length} 镜</span>
            <div className="flex flex-wrap items-center gap-2">
              <ModelSelect
                label="图片"
                value={imageModelId}
                onChange={(v) => {
                  setImageModelId(v);
                  onChange({ imageModelId: v });
                }}
                models={imageModels}
              />
              <ModelSelect
                label="视频"
                value={videoModelId}
                onChange={(v) => {
                  setVideoModelId(v);
                  onChange({ videoModelId: v });
                }}
                models={videoModels}
              />
              <ModelSelect
                label="音频"
                value={audioModelId}
                onChange={(v) => {
                  setAudioModelId(v);
                  onChange({ audioModelId: v });
                }}
                models={audioModels}
              />
              <button
                onClick={generateAll}
                disabled={!!genProgress}
                className="flex items-center gap-1.5 rounded-lg bg-ink-800 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-ink-900 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" /> 一键生成全部
              </button>
              <select
                value={exportRatio}
                onChange={(e) => {
                  setExportRatio(e.target.value);
                  onChange({ exportRatio: e.target.value });
                }}
                className="rounded-lg border border-ink-200 bg-ink-50 px-2 py-1.5 text-xs outline-none"
                title="导出画幅"
              >
                {Object.keys(EXPORT_RATIOS).map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-1 text-xs text-ink-500">
                <input
                  type="checkbox"
                  checked={noSubtitle}
                  onChange={(e) => {
                    setNoSubtitle(e.target.checked);
                    onChange({ noSubtitle: e.target.checked });
                  }}
                />
                去掉字幕
              </label>
              <button
                onClick={exportVideo}
                disabled={exporting}
                className="flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-xs font-medium text-white transition hover:bg-brand-600 disabled:opacity-50"
              >
                <Film className="h-3.5 w-3.5" />
                {exporting ? "导出中…" : "导出成片"}
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-ink-200 px-4 py-2">
            <span className="text-xs font-medium text-ink-500">绑定一致性</span>
            <BindChips
              label="角色"
              items={bindCards.ROLE ?? []}
              selected={bindRole}
              onToggle={(id) => setBindRole((t) => (t.includes(id) ? t.filter((x) => x !== id) : [...t, id]))}
            />
            <BindChips
              label="场景"
              items={bindCards.SCENE ?? []}
              selected={bindScene}
              onToggle={(id) => setBindScene((t) => (t.includes(id) ? t.filter((x) => x !== id) : [...t, id]))}
            />
            <BindChips
              label="物品"
              items={bindCards.ITEM ?? []}
              selected={bindItem}
              onToggle={(id) => setBindItem((t) => (t.includes(id) ? t.filter((x) => x !== id) : [...t, id]))}
            />
            <BindStyleSelect items={bindCards.STYLE ?? []} value={bindStyle} onChange={setBindStyle} />
          </div>
          {(genProgress || exportAssetId || exportError) && (
            <div className="border-b border-ink-200 px-4 py-2">
              {genProgress && <span className="text-xs text-brand-600">{genProgress}</span>}
              {exportAssetId && (
                <a
                  href={`/api/assets/${exportAssetId}/download`}
                  className="ml-2 inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                >
                  <Download className="h-3.5 w-3.5" /> 下载 mp4
                </a>
              )}
              {zipAssetId && (
                <a
                  href={`/api/assets/${zipAssetId}/download`}
                  className="ml-2 inline-flex items-center gap-1.5 rounded-lg bg-sky-50 px-3 py-1.5 text-xs font-medium text-sky-700 hover:bg-sky-100"
                >
                  <Download className="h-3.5 w-3.5" /> 下载 zip（源文件）
                </a>
              )}
              {exportError && <span className="text-xs text-red-600">{exportError}</span>}
            </div>
          )}

          <div className="flex-1 overflow-auto p-3">
            <table className="w-full min-w-[1200px] border-collapse text-xs">
              <thead>
                <tr className="bg-ink-50 text-left text-ink-500">
                  <Th>镜号</Th>
                  <Th>时长</Th>
                  <Th w="w-56">画面描述</Th>
                  <Th>景别</Th>
                  <Th w="w-40">光影氛围</Th>
                  <Th w="w-44">对白·旁白</Th>
                  <Th>音效</Th>
                  <Th>运镜</Th>
                  <Th w="w-64">最终提示词</Th>
                  <Th>操作</Th>
                </tr>
              </thead>
              <tbody>
                {shots.map((s, i) => {
                  const dirty = isPromptDirty(s);
                  const isWorking = working?.index === i;
                  return (
                    <tr key={i} className="border-t border-ink-100 align-top">
                      <Td>
                        <span className="text-ink-400">{s.index}</span>
                        <div className="mt-1 flex items-center gap-1">
                          {s.imageAssetId && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={`/api/files/${s.imageAssetId}`}
                              className="h-10 w-10 rounded object-cover"
                              alt=""
                            />
                          )}
                          {s.videoAssetId && (
                            <span title="已生成视频">
                              <Clapperboard className="h-4 w-4 text-rose-500" />
                            </span>
                          )}
                          {s.audioAssetId && (
                            <span title="已生成配音">
                              <AudioLines className="h-4 w-4 text-emerald-500" />
                            </span>
                          )}
                        </div>
                      </Td>
                      <Td>
                        <input
                          type="number"
                          value={s.duration}
                          min={5}
                          max={15}
                          onChange={(e) => updateField(i, "duration", parseInt(e.target.value) || 5)}
                          className="w-14 rounded border border-ink-200 px-1 py-1"
                        />
                      </Td>
                      <Td>
                        <textarea
                          value={s.sceneDesc}
                          onChange={(e) => updateField(i, "sceneDesc", e.target.value)}
                          rows={3}
                          className="w-full resize-y rounded border border-ink-200 px-1.5 py-1"
                        />
                      </Td>
                      <Td>
                        <select
                          value={s.shotSize}
                          onChange={(e) => updateField(i, "shotSize", e.target.value)}
                          className="w-full rounded border border-ink-200 px-1 py-1"
                        >
                          <option value="">—</option>
                          {SHOT_SIZES.map((x) => (
                            <option key={x} value={x}>
                              {x}
                            </option>
                          ))}
                        </select>
                      </Td>
                      <Td>
                        <textarea
                          value={s.lighting}
                          onChange={(e) => updateField(i, "lighting", e.target.value)}
                          rows={2}
                          className="w-full resize-y rounded border border-ink-200 px-1.5 py-1"
                        />
                      </Td>
                      <Td>
                        <textarea
                          value={linesToText(s.lines)}
                          onChange={(e) => updateField(i, "lines", textToLines(e.target.value))}
                          rows={3}
                          placeholder="旁白：…&#10;对白：…"
                          className="w-full resize-y rounded border border-ink-200 px-1.5 py-1"
                        />
                      </Td>
                      <Td>
                        <input
                          value={s.sfx}
                          onChange={(e) => updateField(i, "sfx", e.target.value)}
                          className="w-full rounded border border-ink-200 px-1 py-1"
                        />
                      </Td>
                      <Td>
                        <select
                          value={s.cameraMove}
                          onChange={(e) => updateField(i, "cameraMove", e.target.value)}
                          className="w-full rounded border border-ink-200 px-1 py-1"
                        >
                          <option value="">—</option>
                          {CAMERA_MOVES.map((x) => (
                            <option key={x} value={x}>
                              {x}
                            </option>
                          ))}
                        </select>
                      </Td>
                      <Td>
                        <div className="flex gap-1">
                          <textarea
                            value={s.finalPrompt}
                            onChange={(e) => updateField(i, "finalPrompt", e.target.value)}
                            rows={3}
                            className="flex-1 resize-y rounded border border-ink-200 px-1.5 py-1"
                          />
                          <button
                            onClick={() => resync(i)}
                            title="按分镜信息重新合成"
                            className="self-start rounded p-1 text-ink-400 hover:bg-ink-50 hover:text-brand"
                          >
                            {syncingIdx === i ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <RefreshCw className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                        {dirty && (
                          <span className="mt-0.5 inline-block rounded bg-amber-50 px-1 text-[10px] text-amber-600">
                            内容已变更
                          </span>
                        )}
                      </Td>
                      <Td>
                        <div className="flex flex-col gap-1">
                          <button
                            onClick={() => generateShotImage(i).catch((e) => setError(e instanceof Error ? e.message : "失败"))}
                            disabled={!!working || !!genProgress}
                            className="flex items-center justify-center gap-1 rounded bg-brand-50 px-2 py-1 text-brand-600 hover:bg-brand-100 disabled:opacity-50"
                          >
                            {isWorking && working?.stage === "image" ? "生成中…" : s.imageAssetId ? "重新生图" : "生图"}
                          </button>
                          <button
                            onClick={() => generateShotVideo(i).catch((e) => setError(e instanceof Error ? e.message : "失败"))}
                            disabled={!!working || !!genProgress}
                            className="flex items-center justify-center gap-1 rounded bg-rose-50 px-2 py-1 text-rose-600 hover:bg-rose-100 disabled:opacity-50"
                          >
                            {isWorking && working?.stage === "video" ? "生成中…" : s.videoAssetId ? "重新生视频" : "图生视频"}
                          </button>
                          <button
                            onClick={() => generateShotAudio(i).catch((e) => setError(e instanceof Error ? e.message : "失败"))}
                            disabled={!!working || !!genProgress}
                            className="flex items-center justify-center gap-1 rounded bg-emerald-50 px-2 py-1 text-emerald-600 hover:bg-emerald-100 disabled:opacity-50"
                          >
                            {isWorking && working?.stage === "audio" ? "生成中…" : s.audioAssetId ? "重新配音" : "配音"}
                          </button>
                          <button
                            onClick={() => removeShot(i)}
                            className="flex items-center justify-center gap-1 rounded px-2 py-1 text-ink-400 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-3 w-3" /> 删除
                          </button>
                        </div>
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function ModelSelect({
  label,
  value,
  onChange,
  models,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  models: Model[];
}) {
  return (
    <label className="flex items-center gap-1 text-xs text-ink-500">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="rounded-lg border border-ink-200 bg-ink-50 px-2 py-1.5 text-xs outline-none"
      >
        <option value="">—</option>
        {models.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
            {m.mock ? "（测试）" : ""}
          </option>
        ))}
      </select>
    </label>
  );
}

function Th({ children, w }: { children: React.ReactNode; w?: string }) {
  return <th className={`px-2 py-2 font-medium ${w ?? ""}`}>{children}</th>;
}
function Td({ children }: { children: React.ReactNode }) {
  return <td className="px-2 py-1.5">{children}</td>;
}

function BindChips({
  label,
  items,
  selected,
  onToggle,
}: {
  label: string;
  items: { id: string; name: string }[];
  selected: string[];
  onToggle: (id: string) => void;
}) {
  if (!items.length) return null;
  return (
    <span className="flex items-center gap-1">
      <span className="text-xs text-ink-400">{label}</span>
      {items.map((c) => (
        <button
          key={c.id}
          onClick={() => onToggle(c.id)}
          className={`rounded-full px-2 py-0.5 text-[10px] transition ${
            selected.includes(c.id)
              ? "bg-brand text-white"
              : "bg-ink-100 text-ink-600 hover:bg-ink-200"
          }`}
        >
          {c.name}
        </button>
      ))}
    </span>
  );
}

function BindStyleSelect({
  items,
  value,
  onChange,
}: {
  items: { id: string; name: string }[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex items-center gap-1 text-xs text-ink-400">
      风格
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="rounded border border-ink-200 bg-ink-50 px-1 py-0.5 text-[10px]"
      >
        <option value="">—</option>
        {items.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  );
}
