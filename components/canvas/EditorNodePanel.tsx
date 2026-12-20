"use client";

import { useEffect, useRef, useState } from "react";
import {
  X,
  Plus,
  Upload,
  Trash2,
  Film,
  Download,
  Music,
  Mic,
  Volume2,
  VolumeX,
  Captions,
  Pencil,
  ArrowUp,
  ArrowDown,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Minimize2,
  Maximize,
  Minimize,
  Scissors,
  Play,
  Pause,
  Undo2,
  Redo2,
} from "lucide-react";
import type { CanvasRFNode, CanvasRFEdge } from "@/lib/canvasTypes";
import { randomUUID } from "@/lib/uuid";
import {
  migrateEditorData,
  xToTime,
  snapTime,
  clamp,
  formatTimecode,
  trimClipToRange,
  type Timeline,
  type TimelineClip,
  type SubtitleCue,
} from "@/lib/timeline";

// 剪辑器节点：多轨时间线（V 视频 / A3 BGM，A1 对白 / A2 音效暂挂片段上）。
// 视频/音频节点连到本节点后，自动把产物导入对应轨道；片段可拖拽排序、首尾裁剪。
// 数据存于 node.data.editor（v2 时间线），导出走 /api/export（后端 ffmpeg 多轨合成）。

type Asset = { id: string; name: string; kind: "IMAGE" | "VIDEO" | "AUDIO" | "TEXT" };

const DEFAULT_PX_PER_SEC = 28;
const MIN_PX_PER_SEC = 8;
const MAX_PX_PER_SEC = 160;
const LABEL_COL_W = 96;

// 导出画幅选择（映射到 width/height 提交给后端）
const EXPORT_RATIOS: Record<string, { width: number; height: number }> = {
  "16:9": { width: 1280, height: 720 },
  "9:16": { width: 720, height: 1280 },
  "1:1": { width: 720, height: 720 },
};

// 重排 V 轨：按顺序累计 startTime；A1/A2 有 parentClipId 的对齐到父片段；
// BGM 仅 autoFill 的片段铺满整条时间线（用户手动设起止后保持不动）。
// 返回新 Timeline（纯函数）。
function renumber(tl: Timeline): Timeline {
  let t = 0;
  const V = tl.tracks.V.map((c, i) => {
    const n = { ...c, startTime: t };
    t += Math.max(1, c.duration);
    // 末尾片段无下一片段，清理残留转场
    if (i === tl.tracks.V.length - 1 && n.transitionOut) n.transitionOut = undefined;
    return n;
  });
  const total = t;
  const VById = new Map(V.map((c) => [c.id, c]));
  const realign = (track: TimelineClip[]): TimelineClip[] =>
    track
      .filter((a) => !a.parentClipId || VById.has(a.parentClipId))
      .map((a) => {
        if (!a.parentClipId) return a;
        const parent = VById.get(a.parentClipId)!;
        return { ...a, startTime: parent.startTime, duration: parent.duration };
      });
  const A1 = realign(tl.tracks.A1);
  const A2 = realign(tl.tracks.A2);
  // BGM：仅 autoFill 的片段自动铺满总长；用户手动设置起止后（autoFill=false）保持不动
  const A3 = tl.tracks.A3.map((b) =>
    b.autoFill ? { ...b, startTime: 0, duration: total || 1 } : b,
  );
  return { ...tl, tracks: { ...tl.tracks, V, A1, A2, A3 } };
}

// ---- 音频波形（异步解码 + 峰值缓存） ----

type Peaks = number[];

const waveformCache = new Map<string, Promise<Peaks | null>>();
let sharedAudioCtx: AudioContext | null = null;

function getAudioCtx(): AudioContext {
  if (!sharedAudioCtx) sharedAudioCtx = new AudioContext();
  return sharedAudioCtx;
}

const WAVEFORM_RES = 200; // 固定高分辨率峰值，组件内按宽度降采样

function loadPeaks(assetId: string): Promise<Peaks | null> {
  const hit = waveformCache.get(assetId);
  if (hit) return hit;
  const p = (async () => {
    try {
      const res = await fetch(`/api/files/${assetId}`);
      if (!res.ok) return null;
      const buf = await res.arrayBuffer();
      const audio = await getAudioCtx().decodeAudioData(buf);
      const data = audio.getChannelData(0);
      const peaks: number[] = new Array(WAVEFORM_RES).fill(0);
      const step = Math.max(1, Math.floor(data.length / WAVEFORM_RES));
      for (let b = 0; b < WAVEFORM_RES; b++) {
        const start = b * step;
        const end = Math.min(data.length, start + step);
        let max = 0;
        for (let i = start; i < end; i++) {
          const v = Math.abs(data[i]);
          if (v > max) max = v;
        }
        peaks[b] = max;
      }
      const maxPeak = Math.max(1e-4, ...peaks);
      return peaks.map((v) => v / maxPeak);
    } catch {
      return null;
    }
  })();
  waveformCache.set(assetId, p);
  return p;
}

function downsamplePeaks(peaks: Peaks, buckets: number): Peaks {
  if (buckets >= peaks.length) return peaks;
  const out: number[] = new Array(buckets).fill(0);
  const step = peaks.length / buckets;
  for (let b = 0; b < buckets; b++) {
    const start = Math.floor(b * step);
    const end = Math.max(start + 1, Math.floor((b + 1) * step));
    let max = 0;
    for (let i = start; i < end && i < peaks.length; i++) max = Math.max(max, peaks[i]);
    out[b] = max;
  }
  return out;
}

function Waveform({ assetId, width, height }: { assetId: string; width?: number; height: number }) {
  const [peaks, setPeaks] = useState<Peaks | null>(null);
  const [measured, setMeasured] = useState<number | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let mounted = true;
    loadPeaks(assetId).then((p) => {
      if (mounted) setPeaks(p);
    });
    return () => {
      mounted = false;
    };
  }, [assetId]);

  // 未显式指定宽度时，按容器宽度自适应（修 BGM 波形写死 600 的问题）
  useEffect(() => {
    if (width != null) return;
    const el = boxRef.current;
    if (!el) return;
    const update = () => setMeasured(Math.max(40, el.clientWidth));
    update();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
  }, [width]);

  const w = width ?? measured ?? 600;
  if (!peaks) return <div ref={boxRef} className="h-full w-full bg-black/10" />;
  const buckets = Math.max(8, Math.min(peaks.length, Math.floor(w / 3)));
  const bars = downsamplePeaks(peaks, buckets);
  const barW = w / bars.length;
  return (
    <div ref={boxRef} className="h-full w-full">
      <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" className="block h-full w-full">
        {bars.map((p, i) => {
          const bh = Math.max(1, p * height);
          return (
            <rect
              key={i}
              x={i * barW}
              y={(height - bh) / 2}
              width={Math.max(0.5, barW - 0.5)}
              height={bh}
              fill="currentColor"
              opacity={0.8}
            />
          );
        })}
      </svg>
    </div>
  );
}

async function pollJob(jobId: string, opts?: { timeoutMs?: number }) {
  const deadline = opts?.timeoutMs ? Date.now() + opts.timeoutMs : 0;
  for (;;) {
    const res = await fetch(`/api/jobs/${jobId}`);
    const d = await res.json();
    const job = d.job;
    if (!job) throw new Error("任务不存在");
    if (job.status === "SUCCESS") return job;
    if (job.status === "FAILED" || job.status === "CANCELLED") {
      throw new Error(job.error || "导出失败");
    }
    if (deadline && Date.now() > deadline) {
      throw new Error("导出超时，请确认 worker 是否运行");
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

// 读取视频真实时长（浏览器 metadata），失败/超时回退到 fallback。
function probeVideoDuration(assetId: string, fallback = 5): Promise<number> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    let settled = false;
    let timer: number | undefined;
    const finish = (d: number) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) window.clearTimeout(timer);
      v.removeAttribute("src");
      try {
        v.load();
      } catch {
        // ignore
      }
      resolve(Number.isFinite(d) && d > 0 ? d : fallback);
    };
    timer = window.setTimeout(() => finish(fallback), 4000);
    v.addEventListener("loadedmetadata", () => finish(v.duration), { once: true });
    v.addEventListener("error", () => finish(fallback), { once: true });
    v.src = `/api/files/${assetId}`;
  });
}

export function EditorNodePanel({
  node,
  nodes,
  edges,
  onClose,
  onChange,
  onChangeNoUndo,
  saving,
  saveError,
  onDelete,
}: {
  node: CanvasRFNode;
  nodes: CanvasRFNode[];
  edges: CanvasRFEdge[];
  onClose: () => void;
  onChange: (patch: Record<string, unknown>) => void;
  onChangeNoUndo: (patch: Record<string, unknown>) => void;
  saving: boolean;
  saveError: boolean;
  onDelete: () => void;
}) {
  const [timeline, setTimeline] = useState<Timeline>(() => migrateEditorData(node.data.editor));
  const [label, setLabel] = useState<string>((node.data.label as string) ?? "");
  const [assets, setAssets] = useState<Asset[]>([]);
  const [exporting, setExporting] = useState(false);
  const [noSubtitle, setNoSubtitle] = useState((node.data.noSubtitle as boolean) ?? false);
  const [exportRatio, setExportRatio] = useState((node.data.exportRatio as string) ?? "16:9");
  const [exportName, setExportName] = useState((node.data.exportName as string) ?? "");
  const [exportAssetId, setExportAssetId] = useState<string | null>(null);
  const [zipAssetId, setZipAssetId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [importing, setImporting] = useState(false);
  const [audioImportTrack, setAudioImportTrack] = useState<"A1" | "A2" | "A3">("A3");
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [pxPerSec, setPxPerSec] = useState(DEFAULT_PX_PER_SEC);
  const [playhead, setPlayhead] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [previewLarge, setPreviewLarge] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  // 字幕弹窗：null=关闭；{text} 新增；{id,text} 编辑
  const [subtitleDialog, setSubtitleDialog] = useState<{ id?: string; text: string } | null>(null);
  const [inPoint, setInPoint] = useState<number | null>(null);
  const [outPoint, setOutPoint] = useState<number | null>(null);
  const [editMode, setEditMode] = useState<"select" | "roll">("select");
  const [rollDraft, setRollDraft] = useState<{ seam: number; leftDur: number; rightDur: number; rightSource: number } | null>(null);
  const rollRef = useRef<{
    seam: number;
    startX: number;
    leftDur: number;
    rightDur: number;
    rightSource: number;
    last?: { leftDur: number; rightDur: number; rightSource: number };
  } | null>(null);
  const playheadRef = useRef(0);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const playingClipRef = useRef<TimelineClip | null>(null);
  // 连续播放：防止 timeupdate + ended 对同一片段重复「前进」
  const advanceGuardRef = useRef(false);
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const timelineRef = useRef(timeline);
  const trackRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const historyRef = useRef<Timeline[]>([]);
  const historyIdxRef = useRef(-1);
  // 已导入的产物 assetId（避免边导入 effect 因 nodes 变化而重复导入/死循环）
  const importedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    fetch("/api/assets")
      .then((r) => r.json())
      .then((d) => setAssets(d.assets ?? []));
    // 面板卸载时停止所有预览音频
    return () => {
      for (const el of audioElsRef.current.values()) {
        el.pause();
      }
    };
  }, []);

  const persist = (next: Timeline) => {
    const h = historyRef.current;
    const idx = historyIdxRef.current;
    if (h.length === 0) {
      historyRef.current = [timeline, next];
      historyIdxRef.current = 1;
    } else {
      const nh = [...h.slice(0, idx + 1), next].slice(-60);
      historyRef.current = nh;
      historyIdxRef.current = nh.length - 1;
    }
    setTimeline(next);
    onChangeNoUndo({ editor: next });
  };

  function undoEdit() {
    const idx = historyIdxRef.current;
    if (idx <= 0) return;
    const prev = historyRef.current[idx - 1];
    historyIdxRef.current = idx - 1;
    setTimeline(prev);
    onChangeNoUndo({ editor: prev });
  }

  function redoEdit() {
    const h = historyRef.current;
    const idx = historyIdxRef.current;
    if (idx < 0 || idx >= h.length - 1) return;
    const next = h[idx + 1];
    historyIdxRef.current = idx + 1;
    setTimeline(next);
    onChangeNoUndo({ editor: next });
  }

  // 读入边：自动把已连接节点的产物导入对应轨道
  // shots → V（分镜）；video/image → V；voice → A1 对白；sfx → A2 音效；bgm / 旧 audio → A3 BGM
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const tl = migrateEditorData(node.data.editor);
      const clipsToAdd: TimelineClip[] = [];
      const voiceToAdd: TimelineClip[] = [];
      const sfxToAdd: TimelineClip[] = [];
      const bgmToAdd: TimelineClip[] = [];
      const firstVId = tl.tracks.V[0]?.id;
      const imported = importedRef.current;
      for (const e of edges) {
        if (e.target !== node.id) continue;
        const src = nodes.find((n) => n.id === e.source);
        if (!src) continue;
        const port = e.data?.targetPort ?? e.targetHandle;
        const name = (src.data.label as string) || "素材";

        // SCRIPT 分镜：按镜序导入已生成的视频/图片
        if (port === "shots") {
          const shots = (src.data.shots as { videoAssetId?: string; imageAssetId?: string; duration?: number; index?: number }[] | undefined) ?? [];
          for (const s of shots) {
            const shotAssetId = s.videoAssetId || s.imageAssetId;
            if (!shotAssetId || imported.has(shotAssetId)) continue;
            if (clipsToAdd.some((c) => c.assetId === shotAssetId)) continue;
            clipsToAdd.push({
              id: randomUUID(),
              assetId: shotAssetId,
              name: `${name}·${s.index ?? ""}`.trim(),
              kind: s.videoAssetId ? "video" : "image",
              trackId: "V",
              startTime: 0,
              // 视频镜读真实时长；图片镜保留分镜声明的展示时长
              duration: s.videoAssetId ? 0 : Math.max(1, s.duration ?? 5),
              sourceStart: 0,
            });
          }
          continue;
        }

        const assetId = (src.data.resultAssetId as string) || (src.data.assetId as string);
        if (!assetId || imported.has(assetId)) continue;
        if (port === "voice") {
          if (!voiceToAdd.some((a) => a.assetId === assetId)) {
            const voiceText = String((src.data.prompt as string) ?? "").trim();
            voiceToAdd.push({
              id: randomUUID(),
              assetId,
              name,
              kind: "audio",
              trackId: "A1",
              startTime: 0,
              duration: 3,
              sourceStart: 0,
              parentClipId: firstVId,
              ...(voiceText ? { subtitle: voiceText } : {}),
            });
          }
        } else if (port === "sfx") {
          if (!sfxToAdd.some((a) => a.assetId === assetId)) {
            sfxToAdd.push({
              id: randomUUID(),
              assetId,
              name,
              kind: "audio",
              trackId: "A2",
              startTime: 0,
              duration: 3,
              sourceStart: 0,
              parentClipId: firstVId,
            });
          }
        } else if (port === "bgm" || port === "audio") {
          if (!bgmToAdd.some((b) => b.assetId === assetId)) {
            bgmToAdd.push({
              id: randomUUID(),
              assetId,
              name,
              kind: "audio",
              trackId: "A3",
              startTime: 0,
              duration: 1,
              sourceStart: 0,
              autoFill: true,
              volume: 0.6,
            });
          }
        } else if (!clipsToAdd.some((c) => c.assetId === assetId)) {
          clipsToAdd.push({
            id: randomUUID(),
            assetId,
            name,
            kind: src.data.type === "IMAGE" ? "image" : "video",
            trackId: "V",
            startTime: 0,
            // 视频读真实时长（0 占位），图片默认 1s
            duration: src.data.type === "IMAGE" ? 1 : 0,
            sourceStart: 0,
          });
        }
      }

      // 视频片段读取真实时长（图片片段已在上面填好时长）
      for (const c of clipsToAdd) {
        if (c.kind === "video") c.duration = await probeVideoDuration(c.assetId, 5);
      }
      if (cancelled) return;

      // 仅追加「轨道中尚不存在的素材」，绝不重排已有片段（否则会覆盖用户手动排序）
      const Vnew = clipsToAdd.filter((x) => !tl.tracks.V.some((c) => c.assetId === x.assetId));
      const A1new = voiceToAdd.filter((x) => !tl.tracks.A1.some((a) => a.assetId === x.assetId));
      const A2new = sfxToAdd.filter((x) => !tl.tracks.A2.some((a) => a.assetId === x.assetId));
      const A3new = bgmToAdd.filter((x) => !tl.tracks.A3.some((b) => b.assetId === x.assetId));

      if (Vnew.length || A1new.length || A2new.length || A3new.length) {
        const next = renumber({
          ...tl,
          tracks: {
            ...tl.tracks,
            V: [...tl.tracks.V, ...Vnew],
            A1: [...tl.tracks.A1, ...A1new],
            A2: [...tl.tracks.A2, ...A2new],
            A3: [...tl.tracks.A3, ...A3new],
          },
        });
        for (const c of Vnew) imported.add(c.assetId);
        for (const a of A1new) imported.add(a.assetId);
        for (const a of A2new) imported.add(a.assetId);
        for (const b of A3new) imported.add(b.assetId);
        setTimeline(next);
        onChangeNoUndo({ editor: next });
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edges, nodes]);

  // 素材选择器：资产库（可见）+ 画布内节点产物（生成/导入）
  const nodeVideos: Asset[] = nodes
    .filter(
      (n) =>
        (n.data.type === "VIDEO" || n.data.type === "IMAGE") &&
        ((n.data.resultAssetId as string) || (n.data.assetId as string)),
    )
    .map((n) => ({
      id: ((n.data.resultAssetId as string) || (n.data.assetId as string))!,
      name: `${(n.data.label as string) || "节点"}（节点）`,
      kind: (n.data.type === "IMAGE" ? "IMAGE" : "VIDEO") as Asset["kind"],
    }));
  const nodeAudios: Asset[] = nodes
    .filter(
      (n) =>
        n.data.type === "AUDIO" &&
        ((n.data.resultAssetId as string) || (n.data.assetId as string)),
    )
    .map((n) => ({
      id: ((n.data.resultAssetId as string) || (n.data.assetId as string))!,
      name: `${(n.data.label as string) || "音频"}（节点）`,
      kind: "AUDIO" as Asset["kind"],
    }));

  const seenVideos = new Set<string>();
  const videos = [...nodeVideos, ...assets.filter((a) => a.kind === "IMAGE" || a.kind === "VIDEO")].filter(
    (a) => (seenVideos.has(a.id) ? false : (seenVideos.add(a.id), true)),
  );
  const seenAudios = new Set<string>();
  const audios = [...nodeAudios, ...assets.filter((a) => a.kind === "AUDIO")].filter(
    (a) => (seenAudios.has(a.id) ? false : (seenAudios.add(a.id), true)),
  );

  const clips = timeline.tracks.V;
  // 时间线总长只按 V 轨计算（A1/A2 对白·音效不得撑大时间线）
  const total = clips.reduce((s, c) => s + Math.max(1, c.duration), 0);

  // 滚动裁剪草稿期间，用草稿时长渲染受影响的两个片段
  const displayClips = clips.map((c, i) => {
    if (rollDraft && i === rollDraft.seam) return { ...c, duration: rollDraft.leftDur };
    if (rollDraft && i === rollDraft.seam + 1) return { ...c, duration: rollDraft.rightDur, sourceStart: rollDraft.rightSource };
    return c;
  });
  const seamPositions: number[] = [];
  {
    let acc = 0;
    for (let i = 0; i < displayClips.length - 1; i++) {
      acc += displayClips[i].duration;
      seamPositions.push(acc * pxPerSec);
    }
  }

  async function addClip(asset: Asset) {
    const kind = asset.kind === "VIDEO" ? "video" : "image";
    const duration = kind === "video" ? await probeVideoDuration(asset.id, 5) : 1;
    const clip: TimelineClip = {
      id: randomUUID(),
      assetId: asset.id,
      name: asset.name,
      kind,
      trackId: "V",
      startTime: 0,
      duration,
      sourceStart: 0,
      transitionOut: undefined,
    };
    persist(renumber({ ...timeline, tracks: { ...timeline.tracks, V: [...timeline.tracks.V, clip] } }));
  }

  function patchClip(id: string, patch: Partial<TimelineClip>) {
    const prev = timeline.tracks.V.find((c) => c.id === id);
    const dSource = prev && patch.sourceStart != null ? patch.sourceStart - prev.sourceStart : 0;
    // 视频片段 sourceStart 变化时，同步平移附着在其上的对白/音效，避免音画漂移
    const shift = (track: TimelineClip[]): TimelineClip[] =>
      dSource === 0
        ? track
        : track.map((a) =>
            a.parentClipId === id ? { ...a, sourceStart: Math.max(0, (a.sourceStart ?? 0) + dSource) } : a,
          );
    persist(
      renumber({
        ...timeline,
        tracks: {
          ...timeline.tracks,
          V: timeline.tracks.V.map((c) => (c.id === id ? { ...c, ...patch } : c)),
          A1: shift(timeline.tracks.A1),
          A2: shift(timeline.tracks.A2),
        },
      }),
    );
  }

  function removeClip(id: string) {
    const arr = timeline.tracks.V;
    const idx = arr.findIndex((c) => c.id === id);
    let V = arr.filter((c) => c.id !== id);
    // 删除中间片段后，清理前一片段指向被删片段的转场
    if (idx > 0 && idx < arr.length - 1) {
      const prevId = arr[idx - 1].id;
      V = V.map((c) => (c.id === prevId ? { ...c, transitionOut: undefined } : c));
    }
    persist(renumber({ ...timeline, tracks: { ...timeline.tracks, V } }));
  }

  function moveClip(from: number, to: number) {
    if (from === to) return;
    const arr = timeline.tracks.V;
    const V = [...arr];
    const [item] = V.splice(from, 1);
    V.splice(to, 0, item);
    // 重排改变相邻关系：清理移动片段与其前后相邻片段的转场，避免转场错误作用到新邻居
    const stale = new Set<string>([item.id]);
    if (from > 0) stale.add(arr[from - 1].id);
    if (to > 0) stale.add(V[to - 1].id);
    const cleaned = V.map((c, i) =>
      i === V.length - 1 || stale.has(c.id) ? { ...c, transitionOut: undefined } : c,
    );
    persist(renumber({ ...timeline, tracks: { ...timeline.tracks, V: cleaned } }));
  }

  // 滚动裁剪：一次提交同时改左右两个片段
  function patchRoll(leftId: string, leftPatch: Partial<TimelineClip>, rightId: string, rightPatch: Partial<TimelineClip>) {
    const prevRight = timeline.tracks.V.find((c) => c.id === rightId);
    const dSource = prevRight && rightPatch.sourceStart != null ? rightPatch.sourceStart - prevRight.sourceStart : 0;
    const shift = (track: TimelineClip[]): TimelineClip[] =>
      dSource === 0
        ? track
        : track.map((a) =>
            a.parentClipId === rightId ? { ...a, sourceStart: Math.max(0, (a.sourceStart ?? 0) + dSource) } : a,
          );
    persist(
      renumber({
        ...timeline,
        tracks: {
          ...timeline.tracks,
          V: timeline.tracks.V.map((c) =>
            c.id === leftId ? { ...c, ...leftPatch } : c.id === rightId ? { ...c, ...rightPatch } : c,
          ),
          A1: shift(timeline.tracks.A1),
          A2: shift(timeline.tracks.A2),
        },
      }),
    );
  }

  function beginRoll(seam: number, e: React.PointerEvent) {
    e.preventDefault();
    e.stopPropagation();
    const left = clips[seam];
    const right = clips[seam + 1];
    if (!left || !right) return;
    rollRef.current = {
      seam,
      startX: e.clientX,
      leftDur: left.duration,
      rightDur: right.duration,
      rightSource: right.sourceStart,
    };
    const move = (ev: PointerEvent) => {
      const r = rollRef.current;
      if (!r) return;
      const dSecRaw = (ev.clientX - r.startX) / pxPerSec;
      // 钳制：左右片段都至少保留 1s，滚动保持总时长不变
      const dSec = Math.max(1 - r.leftDur, Math.min(r.rightDur - 1, dSecRaw));
      const leftDur = Math.max(1, Math.round(r.leftDur + dSec));
      const rightDur = Math.max(1, Math.round(r.rightDur - dSec));
      r.last = {
        leftDur,
        rightDur,
        rightSource: right.kind === "video" ? Math.max(0, r.rightSource + dSec) : 0,
      };
      setRollDraft({ seam, ...r.last });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const r = rollRef.current;
      rollRef.current = null;
      setRollDraft(null);
      if (r?.last) {
        patchRoll(
          left.id,
          { duration: r.last.leftDur },
          right.id,
          right.kind === "video"
            ? { duration: r.last.rightDur, sourceStart: r.last.rightSource }
            : { duration: r.last.rightDur },
        );
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function toggleSelect(id: string, additive: boolean) {
    setSelection((prev) => {
      const next = new Set(additive ? prev : []);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function removeSelected() {
    if (!selection.size) return;
    const arr = timeline.tracks.V;
    const removed = new Set<number>();
    arr.forEach((c, i) => {
      if (selection.has(c.id)) removed.add(i);
    });
    // 清理「被删片段前一个片段」的转场
    const clearIds = new Set<string>();
    arr.forEach((c, i) => {
      if (removed.has(i) && i > 0 && !removed.has(i - 1)) clearIds.add(arr[i - 1].id);
    });
    const kept = arr.filter((c) => !selection.has(c.id));
    const V = kept.map((c, i) =>
      i === kept.length - 1 || clearIds.has(c.id) ? { ...c, transitionOut: undefined } : c,
    );
    persist(renumber({ ...timeline, tracks: { ...timeline.tracks, V } }));
    setSelection(new Set());
  }

  function addBgm(asset: Asset) {
    persist(
      renumber({
        ...timeline,
        tracks: {
          ...timeline.tracks,
          A3: [
            ...timeline.tracks.A3,
            {
              id: randomUUID(),
              assetId: asset.id,
              name: asset.name,
              kind: "audio" as const,
              trackId: "A3" as const,
              startTime: 0,
              duration: total || 1,
              sourceStart: 0,
              autoFill: true,
              volume: 0.6,
              loop: false,
              fadeIn: 0,
              fadeOut: 0,
            },
          ],
        },
      }),
    );
  }

  function patchBgm(id: string, patch: Partial<TimelineClip>) {
    persist({
      ...timeline,
      tracks: {
        ...timeline.tracks,
        A3: timeline.tracks.A3.map((b) =>
          b.id === id
            ? { ...b, ...patch, ...(patch.startTime != null || patch.duration != null ? { autoFill: false } : {}) }
            : b,
        ),
      },
    });
  }

  function removeBgm(id: string) {
    persist({
      ...timeline,
      tracks: { ...timeline.tracks, A3: timeline.tracks.A3.filter((b) => b.id !== id) },
    });
  }

  function addSubtitleCue(text: string) {
    const cue: SubtitleCue = {
      id: randomUUID(),
      text,
      startTime: safePlayhead,
      duration: clamp(Math.min(3, Math.max(1, total - safePlayhead)), 1, 600),
    };
    persist({ ...timeline, subtitles: [...timeline.subtitles, cue] });
  }

  function openAddSubtitle() {
    setSubtitleDialog({ text: "" });
  }

  function openEditSubtitle(cue: SubtitleCue) {
    setSubtitleDialog({ id: cue.id, text: cue.text });
  }

  function confirmSubtitleDialog() {
    if (!subtitleDialog) return;
    const text = subtitleDialog.text.trim();
    setSubtitleDialog(null);
    if (!text) return;
    if (subtitleDialog.id) patchSubtitleCue(subtitleDialog.id, { text });
    else addSubtitleCue(text);
  }

  function patchSubtitleCue(id: string, patch: Partial<SubtitleCue>) {
    persist({
      ...timeline,
      subtitles: timeline.subtitles.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    });
  }

  function removeSubtitleCue(id: string) {
    persist({ ...timeline, subtitles: timeline.subtitles.filter((s) => s.id !== id) });
  }

  function zoomIn() {
    setPxPerSec((p) => clamp(Math.round(p * 1.25), MIN_PX_PER_SEC, MAX_PX_PER_SEC));
  }
  function zoomOut() {
    setPxPerSec((p) => clamp(Math.round(p / 1.25), MIN_PX_PER_SEC, MAX_PX_PER_SEC));
  }
  function fitView() {
    const el = trackRef.current;
    const avail = el ? el.clientWidth - LABEL_COL_W : 600;
    setPxPerSec(clamp(avail / Math.max(1, total), MIN_PX_PER_SEC, MAX_PX_PER_SEC));
  }

  function onRulerSeek(e: React.PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const raw = clamp(xToTime(e.clientX - rect.left, pxPerSec), 0, total);
    // 吸附：优先片段边界（阈值 0.3s），否则吸附到 0.5s 网格
    let best = snapTime(raw, 0.5);
    let bestDist = Math.abs(raw - best);
    for (const c of clips) {
      for (const b of [c.startTime, c.startTime + c.duration]) {
        const d = Math.abs(raw - b);
        if (d < 0.3 && d < bestDist) {
          best = b;
          bestDist = d;
        }
      }
    }
    setPlayhead(best);
  }

  const safePlayhead = Math.min(playhead, total);

  function clipAtPlayhead(): TimelineClip | undefined {
    return clips.find(
      (c) => safePlayhead >= c.startTime - 1e-6 && safePlayhead < c.startTime + c.duration - 1e-6,
    );
  }
  const currentClip = clipAtPlayhead();
  const previewOffset = currentClip ? safePlayhead - currentClip.startTime + currentClip.sourceStart : 0;

  function addAudioClip(trackId: "A1" | "A2", asset: Asset) {
    const parent = clipAtPlayhead();
    const clip: TimelineClip = {
      id: randomUUID(),
      assetId: asset.id,
      name: asset.name,
      kind: "audio",
      trackId,
      startTime: parent ? parent.startTime : safePlayhead,
      duration: parent
        ? parent.duration
        : clamp(Math.min(3, Math.max(1, total - safePlayhead)), 1, 600),
      sourceStart: 0,
      parentClipId: parent?.id,
    };
    persist({ ...timeline, tracks: { ...timeline.tracks, [trackId]: [...timeline.tracks[trackId], clip] } });
  }

  function removeAudioClip(trackId: "A1" | "A2", id: string) {
    persist({
      ...timeline,
      tracks: { ...timeline.tracks, [trackId]: timeline.tracks[trackId].filter((c) => c.id !== id) },
    });
  }

  function moveAudioClip(trackId: "A1" | "A2", id: string, patch: Partial<TimelineClip>) {
    persist({
      ...timeline,
      tracks: {
        ...timeline.tracks,
        [trackId]: timeline.tracks[trackId].map((c) => (c.id === id ? { ...c, ...patch } : c)),
      },
    });
  }

  // 本地导入：上传视频/图片/音频 → 按类型入轨（音频按 audioImportTrack 选择去向）
  async function handleImportFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setImporting(true);
    setError("");
    const added: Asset[] = [];
    try {
      for (const f of Array.from(files)) {
        const fd = new FormData();
        fd.append("file", f);
        const res = await fetch("/api/assets", { method: "POST", body: fd });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || `上传失败：${f.name}`);
        added.push(d.asset as Asset);
      }
      // 全部上传成功后一次性入轨（一条撤销记录）
      let next = timeline;
      for (const a of added) {
        if (a.kind === "VIDEO" || a.kind === "IMAGE") {
          const kind = a.kind === "VIDEO" ? "video" : "image";
          const duration = kind === "video" ? await probeVideoDuration(a.id, 5) : 1;
          next = {
            ...next,
            tracks: {
              ...next.tracks,
              V: [
                ...next.tracks.V,
                {
                  id: randomUUID(),
                  assetId: a.id,
                  name: a.name,
                  kind,
                  trackId: "V",
                  startTime: 0,
                  duration,
                  sourceStart: 0,
                },
              ],
            },
          };
        } else if (a.kind === "AUDIO") {
          const parent = clipAtPlayhead();
          if (audioImportTrack === "A1" || audioImportTrack === "A2") {
            const clip: TimelineClip = {
              id: randomUUID(),
              assetId: a.id,
              name: a.name,
              kind: "audio",
              trackId: audioImportTrack,
              startTime: parent ? parent.startTime : safePlayhead,
              duration: parent
                ? parent.duration
                : clamp(Math.min(3, Math.max(1, total - safePlayhead)), 1, 600),
              sourceStart: 0,
              parentClipId: parent?.id,
            };
            next = {
              ...next,
              tracks: { ...next.tracks, [audioImportTrack]: [...next.tracks[audioImportTrack], clip] },
            };
          } else {
            next = {
              ...next,
              tracks: {
                ...next.tracks,
                A3: [
                  ...next.tracks.A3,
                  {
                    id: randomUUID(),
                    assetId: a.id,
                    name: a.name,
                    kind: "audio",
                    trackId: "A3",
                    startTime: 0,
                    duration: total || 1,
                    sourceStart: 0,
                    autoFill: true,
                    volume: 0.6,
                    loop: false,
                    fadeIn: 0,
                    fadeOut: 0,
                  },
                ],
              },
            };
          }
        }
      }
      persist(renumber(next));
      // 刷新素材选择器，让新上传素材立即可选
      setAssets((prev) => {
        const map = new Map(prev.map((x) => [x.id, x]));
        for (const a of added) if (!map.has(a.id)) map.set(a.id, a);
        return [...map.values()];
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "导入失败");
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  // 在播放头处把片段切成两段（硬切）。
  function splitAtPlayhead() {
    const t = safePlayhead;
    const i = clips.findIndex((c) => t > c.startTime + 1e-6 && t < c.startTime + c.duration - 1e-6);
    if (i < 0) {
      setError("请先把播放头定位到片段内部，再分割");
      return;
    }
    const c = clips[i];
    const leftDur = Math.max(1, Math.round(t - c.startTime));
    const rightDur = Math.max(1, Math.round(c.duration - leftDur));
    if (leftDur < 1 || rightDur < 1) {
      setError("片段太短，无法分割");
      return;
    }
    const left: TimelineClip = { ...c, id: randomUUID(), duration: leftDur, transitionOut: undefined };
    const right: TimelineClip = {
      ...c,
      id: randomUUID(),
      duration: rightDur,
      sourceStart: c.kind === "video" ? c.sourceStart + leftDur : 0,
      subtitle: undefined,
    };
    // 同步切开对齐到该片段的 A1/A2 音频（右半段的音频 sourceStart 前进 leftDur）
    const splitAudio = (track: TimelineClip[]): TimelineClip[] => {
      const out: TimelineClip[] = [];
      for (const a of track) {
        if (a.parentClipId === c.id) {
          out.push({ ...a, id: randomUUID(), duration: leftDur, parentClipId: left.id });
          out.push({
            ...a,
            id: randomUUID(),
            duration: rightDur,
            sourceStart: a.sourceStart + leftDur,
            parentClipId: right.id,
          });
        } else {
          out.push(a);
        }
      }
      return out;
    };
    const A1 = splitAudio(timeline.tracks.A1);
    const A2 = splitAudio(timeline.tracks.A2);
    const V = [...clips];
    V.splice(i, 1, left, right);
    persist(renumber({ ...timeline, tracks: { ...timeline.tracks, V, A1, A2 } }));
    setError("");
  }

  // 面板级快捷键（输入框聚焦时不触发）
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.tagName === "SELECT" ||
          t.tagName === "BUTTON" ||
          t.isContentEditable)
      ) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Delete" || e.key === "Backspace") {
        if (selection.size) {
          e.preventDefault();
          e.stopPropagation();
          removeSelected();
        }
      } else if (e.key.toLowerCase() === "s") {
        e.preventDefault();
        e.stopPropagation();
        splitAtPlayhead();
      } else if (e.key.toLowerCase() === "i") {
        e.preventDefault();
        e.stopPropagation();
        setInPoint(safePlayhead);
      } else if (e.key.toLowerCase() === "o") {
        e.preventDefault();
        e.stopPropagation();
        setOutPoint(safePlayhead);
      } else if (e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        togglePlay();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        e.stopPropagation();
        setPlayhead((p) => Math.max(0, Math.round((p - 1 / 24) * 1000) / 1000));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        e.stopPropagation();
        setPlayhead((p) => Math.min(total, Math.round((p + 1 / 24) * 1000) / 1000));
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // 播放头同步到 ref（供播放读取最新值）
  useEffect(() => {
    playheadRef.current = playhead;
  }, [playhead]);

  // 时间线同步到 ref（供音频预览读取最新轨道）
  useEffect(() => {
    timelineRef.current = timeline;
  }, [timeline]);

  function stopAllPreviewAudio() {
    for (const el of audioElsRef.current.values()) {
      el.pause();
      el.currentTime = 0;
    }
  }

  // 预览时同步对白/音效/BGM：播放头落在某音频片段范围内则播放，否则暂停
  function syncPreviewAudio(t: number) {
    const tl = timelineRef.current;
    const items: { clip: TimelineClip; loop: boolean }[] = [
      ...tl.tracks.A1.map((c) => ({ clip: c, loop: false })),
      ...tl.tracks.A2.map((c) => ({ clip: c, loop: false })),
      ...tl.tracks.A3.map((c) => ({ clip: c, loop: !!c.loop })),
    ];
    for (const { clip, loop } of items) {
      const start = clip.startTime;
      const end = clip.startTime + clip.duration;
      const active = t >= start - 1e-6 && t < end - 1e-6;
      let el = audioElsRef.current.get(clip.id);
      if (active) {
        if (!el) {
          el = new Audio(`/api/files/${clip.assetId}`);
          el.loop = loop;
          audioElsRef.current.set(clip.id, el);
        }
        el.volume = clip.volume ?? 1;
        const offset = Math.max(0, t - clip.startTime + (clip.sourceStart ?? 0));
        if (Math.abs(el.currentTime - offset) > 0.25) {
          try {
            el.currentTime = offset;
          } catch {
            // ignore
          }
        }
        void el.play().catch(() => {});
      } else if (el) {
        el.pause();
        el.currentTime = 0;
      }
    }
  }

  function stopPlayback() {
    setPlaying(false);
    playingClipRef.current = null;
    previewVideoRef.current?.pause();
    stopAllPreviewAudio();
  }

  function togglePlay() {
    if (playing) {
      stopPlayback();
      return;
    }
    // 播放头已到结尾/出点：从头（或入点）重新播放，避免点了没反应
    const end = outPoint ?? total;
    if (safePlayhead >= end - 0.05) {
      const restart = inPoint ?? 0;
      playheadRef.current = restart;
      setPlayhead(restart);
    }
    setPlaying(true);
  }

  // 当前视频片段播完（或自然结束）后，前进到下一段；没有下一段则停止。
  function advanceFromClip(clip: TimelineClip) {
    if (advanceGuardRef.current) return;
    advanceGuardRef.current = true;
    const end = outPoint ?? total;
    const clipEnd = clip.startTime + clip.duration;
    if (clipEnd >= end - 1e-6) {
      setPlayhead(Math.min(end, total));
      stopPlayback();
      return;
    }
    const next = timelineRef.current.tracks.V.find((c) => c.startTime >= clipEnd - 1e-6);
    if (!next) {
      setPlayhead(clipEnd);
      stopPlayback();
      return;
    }
    playingClipRef.current = next.kind === "video" ? next : null;
    previewVideoRef.current?.pause();
    playheadRef.current = next.startTime;
    setPlayhead(next.startTime);
    syncPreviewAudio(next.startTime);
  }

  // 播放：视频片段原生播放（含音频），图片/空隙用 rAF 推进
  useEffect(() => {
    if (!playing) return;
    const clip = currentClip;
    if (clip?.kind === "video") {
      playingClipRef.current = clip;
      advanceGuardRef.current = false;
      const v = previewVideoRef.current;
      if (!v) return;
      const start = () => {
        try {
          v.currentTime = previewOffset;
        } catch {
          // ignore
        }
        v.play().catch(() => setPlaying(false));
      };
      if (v.readyState >= 1) start();
      else v.addEventListener("loadedmetadata", start, { once: true });
      return () => v.removeEventListener("loadedmetadata", start);
    }
    // 图片 / 空隙：rAF 推进播放头
    playingClipRef.current = null;
    let raf = 0;
    let last = performance.now();
    const end = outPoint ?? total;
    const startT = inPoint ?? 0;
    const loop = inPoint !== null || outPoint !== null;
    const step = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      let next = playheadRef.current + dt;
      if (next >= end) {
        if (loop) next = startT;
        else {
          next = end;
          setPlaying(false);
        }
      }
      playheadRef.current = next;
      setPlayhead(next);
      syncPreviewAudio(next);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, total, inPoint, outPoint, currentClip?.id, currentClip?.kind]);

  // 视频 timeupdate/ended → 同步播放头；片段播完自动接下一段（连续播放，直到时间线结尾/出点）
  useEffect(() => {
    const v = previewVideoRef.current;
    if (!v || !playing) return;
    const onTime = () => {
      const clip = playingClipRef.current;
      if (!clip || clip.kind !== "video") return;
      const t = clip.startTime + (v.currentTime - clip.sourceStart);
      const end = outPoint ?? total;
      const clipEnd = clip.startTime + clip.duration;
      const effectiveEnd = Math.min(clipEnd, end);
      if (t >= effectiveEnd - 1e-6) {
        advanceFromClip(clip);
        return;
      }
      playheadRef.current = t;
      setPlayhead(t);
      syncPreviewAudio(t);
    };
    // 视频自然结束（源时长 ≤ 片段时长、或最后一段 timeupdate 未到边界）时也前进，避免卡住
    const onEnded = () => {
      const clip = playingClipRef.current;
      if (!clip || clip.kind !== "video") return;
      advanceFromClip(clip);
    };
    v.addEventListener("timeupdate", onTime);
    v.addEventListener("ended", onEnded);
    return () => {
      v.removeEventListener("timeupdate", onTime);
      v.removeEventListener("ended", onEnded);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, currentClip?.id, outPoint, total]);

  // 暂停时：拖动播放头 → 预览 seek
  useEffect(() => {
    const v = previewVideoRef.current;
    if (!v || playing) return;
    const apply = () => {
      try {
        v.currentTime = Math.max(0, previewOffset);
      } catch {
        // ignore
      }
    };
    if (v.readyState >= 1) apply();
    else v.addEventListener("loadedmetadata", apply, { once: true });
    return () => v.removeEventListener("loadedmetadata", apply);
  }, [previewOffset, currentClip?.id, playing]);

  // 停止时暂停视频与所有预览音频
  useEffect(() => {
    if (!playing) {
      previewVideoRef.current?.pause();
      playingClipRef.current = null;
      stopAllPreviewAudio();
    }
  }, [playing]);

  // 静音片段：预览视频跟随 clip.muted（点静音后预览也不出声）
  useEffect(() => {
    const v = previewVideoRef.current;
    if (v) v.muted = currentClip?.muted ?? false;
  }, [currentClip?.id, currentClip?.muted]);

  async function doExport() {
    if (!clips.length) {
      setError("请先添加视频片段");
      return;
    }
    setExporting(true);
    setError("");
    setExportAssetId(null);
    setZipAssetId(null);
    try {
      const rangeStart = inPoint ?? 0;
      const rangeEnd = outPoint ?? total;
      const exportClips = clips
        .map((c) => trimClipToRange(c, rangeStart, rangeEnd))
        .filter((c): c is TimelineClip => !!c);
      if (!exportClips.length) {
        setError("导出范围没有片段");
        return;
      }
      const exportVoice = timeline.tracks.A1
        .map((a) => trimClipToRange(a, rangeStart, rangeEnd))
        .filter((a): a is TimelineClip => !!a);
      const exportSfx = timeline.tracks.A2
        .map((a) => trimClipToRange(a, rangeStart, rangeEnd))
        .filter((a): a is TimelineClip => !!a);
      // 独立字幕轨：手动字幕 + 对白音频片段自动字幕（文本来自音频节点）
      const autoCues = timeline.tracks.A1
        .filter((a) => typeof a.subtitle === "string" && a.subtitle!.trim())
        .map((a) => ({ text: a.subtitle!.trim(), startTime: a.startTime, duration: a.duration }));
      const exportSubtitles = [...autoCues, ...timeline.subtitles]
        .map((s) => {
          const start = Math.max(s.startTime, rangeStart);
          const end = Math.min(s.startTime + s.duration, rangeEnd);
          if (end - start < 0.001) return null;
          return { startTime: start - rangeStart, duration: end - start, text: s.text };
        })
        .filter((s): s is { startTime: number; duration: number; text: string } => !!s);
      const res = await fetch("/api/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: exportName.trim() || (node.data.label as string) || "成片",
          ...(EXPORT_RATIOS[exportRatio] ?? EXPORT_RATIOS["16:9"]),
          clips: exportClips.map((c) => ({
            kind: c.kind,
            assetId: c.assetId,
            duration: c.duration,
            trimStart: c.sourceStart || undefined,
            muted: c.muted || undefined,
            transition: c.transitionOut?.type === "none" ? undefined : c.transitionOut?.type ?? "none",
            transitionDuration: c.transitionOut?.type === "crossfade" ? c.transitionOut.duration : undefined,
          })),
          voice: exportVoice.map((a) => ({
            assetId: a.assetId,
            startTime: a.startTime,
            duration: a.duration,
            sourceStart: a.sourceStart || undefined,
          })),
          sfx: exportSfx.map((a) => ({
            assetId: a.assetId,
            startTime: a.startTime,
            duration: a.duration,
            sourceStart: a.sourceStart || undefined,
          })),
          bgm: timeline.tracks.A3.map((b) => ({
            assetId: b.assetId,
            volume: b.volume,
            loop: b.loop,
            fadeIn: b.fadeIn || undefined,
            fadeOut: b.fadeOut || undefined,
            startTime: b.startTime ?? 0,
            duration: b.autoFill ? undefined : (b.duration || undefined),
            sourceStart: b.sourceStart || undefined,
          })),
          subtitles: exportSubtitles,
          burnSubtitle: !noSubtitle,
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "导出提交失败");
      onChange({ activeJobId: d.job.id });
      const job = await pollJob(d.job.id, { timeoutMs: 30 * 60 * 1000 });
      setExportAssetId(job.result?.mp4AssetId ?? null);
      setZipAssetId(job.result?.zipAssetId ?? null);
      // 回写成片产物，让剪辑器节点的「video 输出口」可被下游消费/发布
      onChange({ resultAssetId: job.result?.mp4AssetId ?? null });
    } catch (e) {
      setError(e instanceof Error ? e.message : "导出失败");
    } finally {
      setExporting(false);
      onChange({ activeJobId: null });
    }
  }

  return (
    <div
      className={`${
        fullscreen
          ? "fixed inset-0 z-50"
          : "absolute inset-x-0 bottom-0 z-10 max-h-[72vh]"
      } flex flex-col border-t border-ink-200 bg-white shadow-soft`}
    >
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
          <span className="text-xs text-ink-400">剪辑器 · 多轨时间线</span>
          <span className={`text-xs ${saveError ? "text-red-600" : "text-ink-400"}`}>
            {saving ? "保存中…" : saveError ? "保存失败" : "已保存"}
          </span>
        </div>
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
            <>
              <select
                value={exportRatio}
                onChange={(e) => {
                  setExportRatio(e.target.value);
                  onChange({ exportRatio: e.target.value });
                }}
                className="rounded border border-ink-200 bg-ink-50 px-2 py-1 text-xs"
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
              <input
                value={exportName}
                onChange={(e) => {
                  setExportName(e.target.value);
                  onChange({ exportName: e.target.value });
                }}
                placeholder="导出名称（可选）"
                maxLength={64}
                title="自定义导出文件名"
                className="w-32 rounded-lg border border-ink-200 bg-ink-50 px-2 py-1.5 text-xs outline-none focus:border-brand"
              />
              <button
                onClick={doExport}
                disabled={exporting || !clips.length}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-xs font-medium text-white transition hover:bg-brand-600 disabled:opacity-50"
              >
                <Film className="h-3.5 w-3.5" />
                {exporting ? "导出中…" : "导出成片"}
              </button>
            </>
          )}
          <button
            onClick={() => setFullscreen((v) => !v)}
            className="rounded p-1.5 text-ink-400 transition hover:bg-ink-50 hover:text-ink-700"
            title={fullscreen ? "退出全屏" : "全屏"}
          >
            {fullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
          </button>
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

      {clips.length > 0 && (
        <div className="border-b border-ink-200 bg-ink-50 px-4 py-3">
          <div className="flex items-center gap-3">
            <button
              onClick={togglePlay}
              className="inline-flex items-center gap-2 rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-white shadow-soft transition hover:bg-brand-600"
              title="播放/暂停 (Space)"
            >
              {playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
              {playing ? "暂停" : "播放"}
            </button>
            <div className="flex items-center gap-1.5 text-xs tabular-nums text-ink-500">
              <span className="font-mono">{formatTimecode(safePlayhead)}</span>
              <span className="text-ink-300">/</span>
              <span className="font-mono">{formatTimecode(total)}</span>
            </div>
            <div className="ml-auto flex items-center gap-1">
              <button
                onClick={() => setPreviewLarge((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                  previewLarge
                    ? "border-brand bg-brand-50 text-brand-700"
                    : "border-ink-200 text-ink-600 hover:bg-ink-50"
                }`}
                title={previewLarge ? "缩小预览" : "放大预览"}
              >
                {previewLarge ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                {previewLarge ? "缩小" : "放大"}
              </button>
            </div>
          </div>
          <div className="mt-3 flex justify-center">
            <ClipPreview clip={currentClip} videoRef={previewVideoRef} large={previewLarge} />
          </div>
        </div>
      )}

      <div className="flex-1 overflow-auto p-4">
        {/* 时间线工具栏 */}
        <div className="mb-2 flex items-center justify-between">
          <div className="text-xs text-ink-600">
            <span className="font-mono tabular-nums">{formatTimecode(safePlayhead)}</span>
            <span className="ml-3 text-ink-400">总长 {total.toFixed(1)}s</span>
            <button
              onClick={splitAtPlayhead}
              disabled={!clips.length}
              className="ml-3 inline-flex items-center gap-1 rounded border border-ink-200 px-2 py-1 text-ink-600 hover:bg-ink-50 disabled:opacity-40"
              title="在播放头处分割片段"
            >
              <Scissors className="h-3 w-3" /> 分割
            </button>
            <button
              onClick={removeSelected}
              disabled={!selection.size}
              className="ml-2 inline-flex items-center gap-1 rounded border border-ink-200 px-2 py-1 text-ink-600 hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
              title="删除所选片段"
            >
              <Trash2 className="h-3 w-3" /> 删除所选{selection.size ? ` (${selection.size})` : ""}
            </button>
            <button
              onClick={() => setInPoint(safePlayhead)}
              className="ml-2 rounded border border-emerald-200 px-2 py-1 text-emerald-600 hover:bg-emerald-50"
              title="设入点 (I)"
            >
              入点
            </button>
            <button
              onClick={() => setOutPoint(safePlayhead)}
              className="ml-1 rounded border border-red-200 px-2 py-1 text-red-600 hover:bg-red-50"
              title="设出点 (O)"
            >
              出点
            </button>
            {(inPoint != null || outPoint != null) && (
              <button
                onClick={() => {
                  setInPoint(null);
                  setOutPoint(null);
                }}
                className="ml-1 rounded border border-ink-200 px-2 py-1 text-ink-500 hover:bg-ink-50"
                title="清除入出点"
              >
                清除
              </button>
            )}
            <span className="ml-3 inline-flex overflow-hidden rounded border border-ink-200">
              <button
                onClick={() => setEditMode("select")}
                className={`px-2 py-1 ${editMode === "select" ? "bg-brand text-white" : "text-ink-600 hover:bg-ink-50"}`}
                title="选择模式：拖拽移动/裁剪（裁剪会波纹移动后续片段）"
              >
                选择
              </button>
              <button
                onClick={() => setEditMode("roll")}
                className={`px-2 py-1 ${editMode === "roll" ? "bg-brand text-white" : "text-ink-600 hover:bg-ink-50"}`}
                title="滚动裁剪：拖动片段接缝，调整前后两段"
              >
                滚动
              </button>
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={undoEdit}
              disabled={historyIdxRef.current <= 0}
              className="rounded p-1 text-ink-500 hover:bg-ink-100 disabled:opacity-30"
              title="撤销（面板内）"
            >
              <Undo2 className="h-4 w-4" />
            </button>
            <button
              onClick={redoEdit}
              disabled={historyIdxRef.current >= historyRef.current.length - 1}
              className="rounded p-1 text-ink-500 hover:bg-ink-100 disabled:opacity-30"
              title="重做（面板内）"
            >
              <Redo2 className="h-4 w-4" />
            </button>
            <button onClick={zoomOut} className="rounded p-1 text-ink-500 hover:bg-ink-100" title="缩小">
              <ZoomOut className="h-4 w-4" />
            </button>
            <span className="w-12 text-center text-xs tabular-nums text-ink-500">{Math.round(pxPerSec)}px/s</span>
            <button onClick={zoomIn} className="rounded p-1 text-ink-500 hover:bg-ink-100" title="放大">
              <ZoomIn className="h-4 w-4" />
            </button>
            <button onClick={fitView} className="rounded p-1 text-ink-500 hover:bg-ink-100" title="适应宽度">
              <Maximize2 className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div ref={trackRef} className="overflow-x-auto rounded-lg border border-ink-200">
          <div className="min-w-max">
            {/* 时间标尺 */}
            <div className="flex">
              <div className="shrink-0 border-r border-ink-100" style={{ width: LABEL_COL_W }} />
              <Ruler
                total={total}
                pxPerSec={pxPerSec}
                playhead={safePlayhead}
                inPoint={inPoint}
                outPoint={outPoint}
                onSeek={onRulerSeek}
              />
            </div>

            {/* 视频轨 V */}
            <div className="flex border-t border-ink-100">
              <div
                className="flex shrink-0 items-center gap-1.5 border-r border-ink-100 p-2 text-xs font-medium text-ink-500"
                style={{ width: LABEL_COL_W }}
              >
                <span className="h-2 w-2 rounded-full bg-brand" />
                <Film className="h-3.5 w-3.5" /> V 视频轨
              </div>
              <div className="relative flex items-start" style={{ minWidth: total * pxPerSec }}>
                {clips.length === 0 ? (
                  <div className="flex h-20 items-center px-3 text-xs text-ink-400">
                    将视频/图片节点连到剪辑器，或从下方选择素材添加片段
                  </div>
                ) : (
                  displayClips.map((c, i) => (
                    <ClipBlock
                      key={c.id}
                      clip={c}
                      index={i}
                      count={displayClips.length}
                      pxPerSec={pxPerSec}
                      dragging={dragIndex === i}
                      dropTarget={dropIndex === i && dragIndex !== null && dragIndex !== i}
                      selected={selection.has(c.id)}
                      rollMode={editMode === "roll"}
                      onPatch={(patch) => patchClip(c.id, patch)}
                      onRemove={() => removeClip(c.id)}
                      onMove={(to) => moveClip(i, to)}
                      onSelect={(additive) => toggleSelect(c.id, additive)}
                      onDragStart={() => setDragIndex(i)}
                      onDragEnterTarget={() => setDropIndex(i)}
                      onDropAt={() => {
                        if (dragIndex !== null && dragIndex !== i) moveClip(dragIndex, i);
                        setDragIndex(null);
                        setDropIndex(null);
                      }}
                      onDragEnd={() => {
                        setDragIndex(null);
                        setDropIndex(null);
                      }}
                    />
                  ))
                )}
                {editMode === "roll" &&
                  clips.length > 1 &&
                  seamPositions.map((x, i) => (
                    <div
                      key={`seam-${i}`}
                      className="absolute top-0 z-10 h-full w-4 -translate-x-1/2 cursor-col-resize"
                      style={{ left: x }}
                      onPointerDown={(e) => beginRoll(i, e)}
                      title="拖动接缝（滚动裁剪）"
                    >
                      <div className="mx-auto h-full w-0.5 bg-brand/60 hover:bg-brand" />
                    </div>
                  ))}
              </div>
            </div>

            {/* 对白轨 A1 */}
            <AudioTrackRow
              icon={<Mic className="h-3.5 w-3.5" />}
              label="A1 对白"
              clips={timeline.tracks.A1}
              total={total}
              pxPerSec={pxPerSec}
              accent="emerald"
              onRemove={(id) => removeAudioClip("A1", id)}
              onMove={(id, patch) => moveAudioClip("A1", id, patch)}
            />
            {/* 音效轨 A2 */}
            <AudioTrackRow
              icon={<Volume2 className="h-3.5 w-3.5" />}
              label="A2 音效"
              clips={timeline.tracks.A2}
              total={total}
              pxPerSec={pxPerSec}
              accent="amber"
              onRemove={(id) => removeAudioClip("A2", id)}
              onMove={(id, patch) => moveAudioClip("A2", id, patch)}
            />

            {/* BGM 轨 A3 */}
            <div className="flex border-t border-ink-100">
              <div
                className="flex shrink-0 items-center gap-1.5 border-r border-ink-100 p-2 text-xs font-medium text-ink-500"
                style={{ width: LABEL_COL_W }}
              >
                <span className="h-2 w-2 rounded-full bg-violet-400" />
                <Music className="h-3.5 w-3.5" /> A3 BGM
              </div>
              <div className="flex-1 p-2">
                {timeline.tracks.A3.length === 0 ? (
                  <div className="py-2 text-xs text-ink-400">音频节点连到剪辑器会自动导入到这里，或从下方添加 BGM</div>
                ) : (
                  <div className="space-y-2">
                    {timeline.tracks.A3.map((b) => (
                      <div key={b.id} className="rounded-lg border border-violet-200 bg-violet-50 p-2">
                        <div className="flex items-center gap-2">
                          <span className="w-32 truncate text-sm text-ink-700">{b.name}</span>
                        <label className="flex items-center gap-1 text-xs text-ink-500">
                          起点
                          <input
                            type="number"
                            min={0}
                            step={0.1}
                            value={b.startTime ?? 0}
                            onChange={(e) => patchBgm(b.id, { startTime: Math.max(0, parseFloat(e.target.value) || 0) })}
                            className="w-14 rounded border border-ink-200 px-1 py-0.5 text-xs"
                          />
                        </label>
                        <label className="flex items-center gap-1 text-xs text-ink-500">
                          时长
                          <input
                            type="number"
                            min={1}
                            step={0.1}
                            value={b.duration ?? total}
                            onChange={(e) => patchBgm(b.id, { duration: Math.max(1, parseFloat(e.target.value) || total) })}
                            className="w-14 rounded border border-ink-200 px-1 py-0.5 text-xs"
                          />
                        </label>
                        <label className="flex items-center gap-1 text-xs text-ink-500">
                          音量
                          <input
                            type="number"
                            min={0}
                            max={1}
                            step={0.1}
                            value={b.volume ?? 0.6}
                            onChange={(e) => patchBgm(b.id, { volume: parseFloat(e.target.value) || 0.6 })}
                            className="w-14 rounded border border-ink-200 px-1 py-0.5 text-xs"
                          />
                        </label>
                        <label className="flex items-center gap-1 text-xs text-ink-500">
                          <input type="checkbox" checked={!!b.loop} onChange={(e) => patchBgm(b.id, { loop: e.target.checked })} />
                          循环
                        </label>
                        <label className="flex items-center gap-1 text-xs text-ink-500">
                          淡入
                          <input
                            type="number"
                            min={0}
                            max={60}
                            value={b.fadeIn ?? 0}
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
                            value={b.fadeOut ?? 0}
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
                        <div className="mt-1.5 h-6 w-full text-violet-500/50">
                          <Waveform assetId={b.assetId} height={24} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <AssetAdd label="添加 BGM" assets={audios} onAdd={addBgm} />
              </div>
            </div>

            {/* 字幕轨 S */}
            <SubtitleTrackRow
              cues={timeline.subtitles}
              total={total}
              pxPerSec={pxPerSec}
              onEdit={openEditSubtitle}
              onPatch={patchSubtitleCue}
              onRemove={removeSubtitleCue}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2">
          <div className="mt-1 flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".mp4,.jpg,.jpeg,.png,.webp,.mp3"
              className="hidden"
              onChange={(e) => void handleImportFiles(e.target.files)}
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={importing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-ink-200 px-3 py-1 text-xs text-ink-700 hover:bg-ink-50 disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" /> {importing ? "导入中…" : "导入本地素材"}
            </button>
            <select
              value={audioImportTrack}
              onChange={(e) => setAudioImportTrack(e.target.value as "A1" | "A2" | "A3")}
              className="rounded border border-ink-200 px-2 py-1 text-xs"
              title="音频导入到的轨道"
            >
              <option value="A3">音频 → BGM</option>
              <option value="A1">音频 → 对白</option>
              <option value="A2">音频 → 音效</option>
            </select>
            <span className="text-xs text-ink-400">视频/图片自动进视频轨</span>
          </div>
          <AssetAdd label="添加片段 (V)" assets={videos} onAdd={addClip} />
          <AssetAdd label="添加对白 (A1)" assets={audios} onAdd={(a) => addAudioClip("A1", a)} />
          <AssetAdd label="添加音效 (A2)" assets={audios} onAdd={(a) => addAudioClip("A2", a)} />
          <button
            onClick={openAddSubtitle}
            className="inline-flex items-center gap-1.5 rounded-lg border border-ink-200 px-3 py-1 text-xs text-ink-700 hover:bg-ink-50"
            title="在播放头处添加一条字幕"
          >
            <Captions className="h-3.5 w-3.5" /> 添加字幕 (S)
          </button>
        </div>
      </div>

      {subtitleDialog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setSubtitleDialog(null)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-ink-200 bg-white p-4 shadow-soft"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-medium text-ink-800">
                {subtitleDialog.id ? "编辑字幕" : "添加字幕"}
              </span>
              <button onClick={() => setSubtitleDialog(null)} className="rounded p-1 text-ink-400 hover:bg-ink-100" title="关闭">
                <X className="h-4 w-4" />
              </button>
            </div>
            <textarea
              autoFocus
              value={subtitleDialog.text}
              onChange={(e) => setSubtitleDialog({ ...subtitleDialog, text: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  confirmSubtitleDialog();
                }
              }}
              rows={3}
              placeholder="输入字幕文字（可多行）"
              className="w-full resize-y rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm text-ink-800 outline-none focus:border-brand"
            />
            <div className="mt-3 flex justify-end gap-2">
              <button
                onClick={() => setSubtitleDialog(null)}
                className="rounded-lg border border-ink-200 px-3 py-1.5 text-sm text-ink-600 hover:bg-ink-50"
              >
                取消
              </button>
              <button
                onClick={confirmSubtitleDialog}
                className="rounded-lg bg-brand px-4 py-1.5 text-sm font-medium text-white hover:bg-brand-600"
              >
                {subtitleDialog.id ? "保存" : "插入"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ClipPreview({
  clip,
  videoRef,
  large,
}: {
  clip: TimelineClip | undefined;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  large?: boolean;
}) {
  const boxClass = `relative flex w-full items-center justify-center overflow-hidden rounded-xl bg-ink-900 shadow-inner transition-[max-width] duration-200 ${
    large ? "aspect-video max-w-4xl" : "aspect-video max-w-md"
  }`;
  if (!clip) {
    return <div className={`${boxClass} text-xs text-ink-400`}>将播放头移到片段上预览</div>;
  }
  if (clip.kind === "image") {
    return (
      <div className={boxClass}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/api/files/${clip.assetId}`} className="h-full w-full object-contain" alt="" />
      </div>
    );
  }
  return (
    <div className={boxClass}>
      {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
      <video
        key={clip.assetId}
        ref={videoRef}
        src={`/api/files/${clip.assetId}`}
        className="h-full w-full object-contain"
        playsInline
        preload="auto"
        muted={clip.muted ?? false}
      />
    </div>
  );
}

function AudioTrackRow({
  icon,
  label,
  clips,
  total,
  pxPerSec,
  accent,
  onRemove,
  onMove,
}: {
  icon: React.ReactNode;
  label: string;
  clips: TimelineClip[];
  total: number;
  pxPerSec: number;
  accent: "emerald" | "amber";
  onRemove: (id: string) => void;
  onMove: (id: string, patch: Partial<TimelineClip>) => void;
}) {
  const borderClass = accent === "emerald" ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50";
  const [drag, setDrag] = useState<{ id: string; startTime: number } | null>(null);
  const dragFinalRef = useRef<{ id: string; startTime: number } | null>(null);

  function beginDrag(e: React.PointerEvent<HTMLDivElement>, a: TimelineClip) {
    if ((e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const base = a.startTime;
    dragFinalRef.current = { id: a.id, startTime: base };
    setDrag({ id: a.id, startTime: base });
    const move = (ev: PointerEvent) => {
      const st = Math.max(0, base + (ev.clientX - startX) / pxPerSec);
      dragFinalRef.current = { id: a.id, startTime: st };
      setDrag({ id: a.id, startTime: st });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setDrag(null);
      const f = dragFinalRef.current;
      dragFinalRef.current = null;
      if (f && f.startTime !== base) {
        // 手动移动即解除跟随父视频片段，改为绝对定位
        onMove(f.id, { startTime: f.startTime, parentClipId: undefined });
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  return (
    <div className="flex border-t border-ink-100">
      <div
        className="flex shrink-0 items-center gap-1.5 border-r border-ink-100 p-2 text-xs font-medium text-ink-500"
        style={{ width: LABEL_COL_W }}
      >
        <span className={`h-2 w-2 rounded-full ${accent === "emerald" ? "bg-emerald-400" : "bg-amber-400"}`} />
        {icon} {label}
      </div>
      <div className="relative h-10 flex-1" style={{ minWidth: total * pxPerSec }}>
        {clips.map((a) => {
          const st = drag?.id === a.id ? drag.startTime : a.startTime;
          return (
            <div
              key={a.id}
              className={`absolute top-1 cursor-ew-resize overflow-hidden rounded border ${borderClass}`}
              style={{ left: st * pxPerSec, width: Math.max(40, a.duration * pxPerSec) }}
              onPointerDown={(e) => beginDrag(e, a)}
              title="拖拽移动（会解除跟随视频片段）"
            >
              <div className="flex h-5 items-center gap-1 px-1.5">
                <span className="truncate text-[10px] text-ink-700" title={a.name}>
                  {a.name}
                </span>
                <span className="ml-auto shrink-0 text-[9px] text-ink-400">{a.duration.toFixed(1)}s</span>
                <button onClick={() => onRemove(a.id)} className="shrink-0 text-ink-400 hover:text-red-600" title="删除">
                  ×
                </button>
              </div>
              <div className={`h-3 w-full ${accent === "emerald" ? "text-emerald-500/60" : "text-amber-500/60"}`}>
                <Waveform assetId={a.assetId} width={Math.max(40, a.duration * pxPerSec)} height={12} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SubtitleTrackRow({
  cues,
  total,
  pxPerSec,
  onEdit,
  onPatch,
  onRemove,
}: {
  cues: SubtitleCue[];
  total: number;
  pxPerSec: number;
  onEdit: (cue: SubtitleCue) => void;
  onPatch: (id: string, patch: Partial<SubtitleCue>) => void;
  onRemove: (id: string) => void;
}) {
  const [drag, setDrag] = useState<{ id: string; startTime: number } | null>(null);
  const dragFinalRef = useRef<{ id: string; startTime: number } | null>(null);

  function beginDrag(e: React.PointerEvent<HTMLDivElement>, s: SubtitleCue) {
    if ((e.target as HTMLElement).closest("button, input, textarea")) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const base = s.startTime;
    dragFinalRef.current = { id: s.id, startTime: base };
    setDrag({ id: s.id, startTime: base });
    const move = (ev: PointerEvent) => {
      const st = clamp(base + (ev.clientX - startX) / pxPerSec, 0, Math.max(0, total));
      dragFinalRef.current = { id: s.id, startTime: st };
      setDrag({ id: s.id, startTime: st });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setDrag(null);
      const f = dragFinalRef.current;
      dragFinalRef.current = null;
      if (f && Math.abs(f.startTime - base) > 0.001) {
        onPatch(f.id, { startTime: f.startTime });
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  return (
    <div className="flex border-t border-ink-100">
      <div
        className="flex shrink-0 items-center gap-1.5 border-r border-ink-100 p-2 text-xs font-medium text-ink-500"
        style={{ width: LABEL_COL_W }}
      >
        <span className="h-2 w-2 rounded-full bg-sky-400" />
        <Captions className="h-3.5 w-3.5" /> S 字幕
      </div>
      <div className="relative h-12 flex-1" style={{ minWidth: Math.max(0, total * pxPerSec) }}>
        {cues.length === 0 && (
          <div className="flex h-full items-center px-3 text-xs text-ink-400">
            点下方「添加字幕」按钮，字幕会烧录进成片（导出可勾选去掉字幕）
          </div>
        )}
        {cues.map((s) => {
          const st = drag?.id === s.id ? drag.startTime : s.startTime;
          const width = Math.max(80, s.duration * pxPerSec);
          return (
            <div
              key={s.id}
              className="absolute top-1 flex cursor-ew-resize items-center gap-1 overflow-hidden rounded border border-sky-200 bg-sky-50 px-1"
              style={{ left: st * pxPerSec, width }}
              onPointerDown={(e) => beginDrag(e, s)}
              title="拖拽移动字幕"
            >
              <span className="min-w-0 flex-1 truncate text-[11px] text-ink-800" title={s.text}>
                {s.text}
              </span>
              <input
                type="number"
                min={0.1}
                max={600}
                step={0.1}
                value={s.duration}
                onChange={(e) =>
                  onPatch(s.id, { duration: clamp(parseFloat(e.target.value) || 1, 0.1, 600) })
                }
                className="w-11 shrink-0 rounded border border-transparent bg-transparent px-0.5 text-right text-[10px] tabular-nums text-ink-500 outline-none focus:border-sky-300 focus:bg-white"
                onPointerDown={(e) => e.stopPropagation()}
                title="字幕时长（秒）"
              />
              <button
                onClick={() => onEdit(s)}
                className="shrink-0 rounded p-0.5 text-ink-400 hover:bg-sky-100 hover:text-sky-700"
                title="编辑字幕文字"
              >
                <Pencil className="h-3 w-3" />
              </button>
              <button onClick={() => onRemove(s.id)} className="shrink-0 text-ink-400 hover:text-red-600" title="删除字幕">
                ×
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Ruler({
  total,
  pxPerSec,
  playhead,
  inPoint,
  outPoint,
  onSeek,
}: {
  total: number;
  pxPerSec: number;
  playhead: number;
  inPoint?: number | null;
  outPoint?: number | null;
  onSeek: (e: React.PointerEvent<HTMLDivElement>) => void;
}) {
  // 保证相邻大刻度间距 >= 48px
  const step = Math.max(1, Math.ceil(48 / pxPerSec));
  const ticks: number[] = [];
  for (let t = 0; t <= total + 0.0001; t += step) ticks.push(Math.round(t * 100) / 100);
  const width = Math.max(total * pxPerSec, 0);
  return (
    <div
      className="relative h-6 cursor-pointer select-none bg-ink-50"
      style={{ width }}
      onPointerDown={onSeek}
    >
      {ticks.map((t) => (
        <div
          key={t}
          className="absolute top-0 h-full border-l border-ink-200"
          style={{ left: t * pxPerSec }}
        >
          <span className="absolute left-1 top-0.5 text-[9px] tabular-nums text-ink-400">
            {t >= 60 ? `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, "0")}` : `${t}s`}
          </span>
        </div>
      ))}
      {inPoint != null && outPoint != null && outPoint > inPoint && (
        <div
          className="absolute top-0 h-full bg-brand/10"
          style={{ left: inPoint * pxPerSec, width: (outPoint - inPoint) * pxPerSec }}
        />
      )}
      {inPoint != null && (
        <div className="absolute top-0 h-full w-px bg-emerald-500" style={{ left: inPoint * pxPerSec }} title="入点 (I)" />
      )}
      {outPoint != null && (
        <div className="absolute top-0 h-full w-px bg-red-500" style={{ left: outPoint * pxPerSec }} title="出点 (O)" />
      )}
      <div
        className="absolute top-0 h-full w-px bg-brand"
        style={{ left: playhead * pxPerSec }}
        title="播放头"
      />
    </div>
  );
}

function ClipBlock({
  clip,
  index,
  count,
  pxPerSec,
  dragging,
  dropTarget,
  selected,
  rollMode,
  onPatch,
  onRemove,
  onMove,
  onSelect,
  onDragStart,
  onDragEnterTarget,
  onDropAt,
  onDragEnd,
}: {
  clip: TimelineClip;
  index: number;
  count: number;
  pxPerSec: number;
  dragging: boolean;
  dropTarget: boolean;
  selected: boolean;
  rollMode: boolean;
  onPatch: (patch: Partial<TimelineClip>) => void;
  onRemove: () => void;
  onMove: (to: number) => void;
  onSelect: (additive: boolean) => void;
  onDragStart: () => void;
  onDragEnterTarget: () => void;
  onDropAt: () => void;
  onDragEnd: () => void;
}) {
  // 拖拽裁剪期间只更新本地草稿，手势结束才写回一次（避免每次 pointermove 都触发撤销/保存）
  const [trimDraft, setTrimDraft] = useState<{ trimStart: number; duration: number } | null>(null);
  const shownTrimStart = trimDraft?.trimStart ?? clip.sourceStart;
  const shownDuration = trimDraft?.duration ?? clip.duration;
  const width = Math.max(24, Math.round(shownDuration * pxPerSec));
  const startXRef = useRef(0);
  const startTrimRef = useRef(0);
  const startDurRef = useRef(0);
  const draftRef = useRef<{ trimStart: number; duration: number } | null>(null);

  function beginTrim(e: React.PointerEvent, side: "left" | "right") {
    e.preventDefault();
    e.stopPropagation();
    startXRef.current = e.clientX;
    startTrimRef.current = clip.sourceStart;
    startDurRef.current = clip.duration;
    draftRef.current = null;
    const move = (ev: PointerEvent) => {
      const dSec = (ev.clientX - startXRef.current) / pxPerSec;
      if (side === "left") {
        if (clip.kind === "video") {
          const trim = Math.max(0, Math.round(startTrimRef.current + dSec));
          const dur = Math.max(1, Math.round(startDurRef.current - (trim - startTrimRef.current)));
          draftRef.current = { trimStart: trim, duration: dur };
        } else {
          draftRef.current = { trimStart: clip.sourceStart, duration: Math.max(1, Math.round(startDurRef.current - dSec)) };
        }
      } else {
        draftRef.current = { trimStart: clip.sourceStart, duration: Math.max(1, Math.round(startDurRef.current + dSec)) };
      }
      setTrimDraft(draftRef.current);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (draftRef.current) onPatch(draftRef.current);
      draftRef.current = null;
      setTrimDraft(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      onDragOver={(e) => e.preventDefault()}
      onDragEnter={onDragEnterTarget}
      onDrop={(e) => {
        e.preventDefault();
        onDropAt();
      }}
      onDragEnd={onDragEnd}
      onClick={(e) => {
        if (e.target === e.currentTarget) onSelect(e.shiftKey);
      }}
      className={`relative shrink-0 select-none overflow-hidden rounded-lg border bg-white p-2 shadow-sm transition ${
        selected
          ? "border-brand ring-2 ring-brand"
          : dropTarget
            ? "border-brand border-l-4"
            : dragging
              ? "border-brand opacity-60"
              : "border-ink-200"
      }`}
      style={{ width }}
    >
      <div className="mb-1 flex items-center justify-between gap-1">
        <span className="truncate text-xs font-medium text-ink-700" title={clip.name}>
          {index + 1}. {clip.name}
        </span>
        <div className="flex items-center gap-0.5">
          {clip.kind === "video" && (
            <button
              onClick={() => onPatch({ muted: !clip.muted })}
              className={`rounded p-0.5 ${
                clip.muted ? "bg-rose-50 text-rose-500" : "text-ink-400 hover:bg-ink-100"
              }`}
              title={clip.muted ? "已静音该段原声（点击恢复）" : "静音该段原声"}
            >
              {clip.muted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
            </button>
          )}
          <button
            disabled={index === 0}
            onClick={() => onMove(index - 1)}
            className="rounded p-0.5 text-ink-400 hover:bg-ink-100 disabled:opacity-30"
            title="前移"
          >
            <ArrowUp className="h-3 w-3" />
          </button>
          <button
            disabled={index === count - 1}
            onClick={() => onMove(index + 1)}
            className="rounded p-0.5 text-ink-400 hover:bg-ink-100 disabled:opacity-30"
            title="后移"
          >
            <ArrowDown className="h-3 w-3" />
          </button>
          <button onClick={onRemove} className="rounded p-0.5 text-ink-400 hover:bg-red-50 hover:text-red-600" title="删除">
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>

      {clip.kind === "image" ? (
        <div className="mb-1 h-12 w-full overflow-hidden rounded bg-ink-100">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/files/${clip.assetId}`} alt="" className="h-full w-full object-cover" />
        </div>
      ) : (
        <div className="mb-1 h-12 w-full overflow-hidden rounded bg-ink-900/80">
          {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
          <video
            src={`/api/files/${clip.assetId}`}
            className="pointer-events-none h-full w-full object-cover"
            muted
            playsInline
            preload="metadata"
          />
        </div>
      )}

      <div className="relative h-6 rounded bg-brand-100/70">
        <div className="absolute inset-x-0 top-0 flex h-full items-center justify-center text-[10px] text-brand-700">
          {shownDuration}s{clip.kind === "video" && shownTrimStart > 0 ? `（${shownTrimStart}s 起）` : ""}
        </div>
        {!rollMode && (
          <>
            <div
              onPointerDown={(e) => beginTrim(e, "left")}
              className="absolute left-0 top-0 h-full w-2 cursor-ew-resize rounded-l bg-brand-300/70 hover:bg-brand-400"
              title="拖拽裁剪起点"
            />
            <div
              onPointerDown={(e) => beginTrim(e, "right")}
              className="absolute right-0 top-0 h-full w-2 cursor-ew-resize rounded-r bg-brand-300/70 hover:bg-brand-400"
              title="拖拽裁剪时长"
            />
          </>
        )}
      </div>

      <div className="mt-1 flex items-center gap-1">
        <select
          value={clip.transitionOut?.type ?? "none"}
          onChange={(e) => {
            const type = e.target.value as "none" | "fade" | "black" | "crossfade";
            onPatch({
              transitionOut:
                type === "none"
                  ? undefined
                  : { type, duration: type === "crossfade" ? clip.transitionOut?.duration ?? 0.5 : 0.3 },
            });
          }}
          className="w-full rounded border border-ink-200 px-1 py-0.5 text-[10px]"
        >
          <option value="none">无转场</option>
          <option value="fade">淡入淡出</option>
          <option value="black">黑场</option>
          <option value="crossfade">交叉溶解</option>
        </select>
        {clip.transitionOut?.type === "crossfade" && (
          <input
            type="number"
            min={0.1}
            max={5}
            step={0.1}
            value={clip.transitionOut.duration}
            onChange={(e) =>
              onPatch({
                transitionOut: { type: "crossfade", duration: Math.max(0.1, parseFloat(e.target.value) || 0.5) },
              })
            }
            className="w-12 rounded border border-ink-200 px-1 py-0.5 text-[10px]"
            title="转场时长（秒）"
          />
        )}
      </div>
    </div>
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
    <div className="mt-2 flex items-center gap-2">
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
