// 剪辑器时间线数据模型（v2）：基于「绝对时间 + 多轨 + 片段间转场」。
// 取代旧的扁平结构 { clips: EditorClip[]; bgm: EditorBgm[] }。
// 片段在时间轴上的位置由 startTime 决定，不再依赖数组下标顺序。

import { randomUUID } from "@/lib/uuid";

// 轨道 id：V 视频轨，A1 对白轨，A2 音效轨，A3 BGM 轨。
export type TrackId = "V" | "A1" | "A2" | "A3";

// 片段间转场（挂在片段尾部 transitionOut，表示「本片段 → 下一片段」的过渡）。
export type Transition = {
  type: "none" | "crossfade" | "fade" | "black";
  duration: number; // 秒
};

export type TimelineClip = {
  id: string;
  assetId: string;
  name: string;
  kind: "image" | "video" | "audio";
  trackId: TrackId;
  startTime: number; // 时间轴起点（秒）
  duration: number; // 时间轴上的长度（秒）
  sourceStart: number; // 源素材裁剪起点（秒）
  sourceDuration?: number; // 源素材可用时长（若已知，视频可省略，导出时再探）
  subtitle?: string; // 旧数据兼容：片段级字幕（已迁移到独立字幕轨，新数据不再写入）
  muted?: boolean; // 视频片段：true 表示导出时去掉该段原声
  volume?: number; // 0..1（A3 BGM 用）
  loop?: boolean; // A3 BGM 用
  fadeIn?: number; // 秒
  fadeOut?: number; // 秒
  transitionOut?: Transition; // 到下一片段的转场
  parentClipId?: string; // 对齐到的 V 片段 id（A1/A2 对白·音效跟随该片段）
  autoFill?: boolean; // A3 BGM 用：true 表示随 V 轨总长自动铺满，用户改起止后置 false
};

// 独立字幕轨的一条字幕（绝对时间定位）。
export type SubtitleCue = {
  id: string;
  text: string;
  startTime: number; // 时间轴起点（秒）
  duration: number; // 时长（秒）
};

export type Timeline = {
  version: 2;
  tracks: Record<TrackId, TimelineClip[]>;
  subtitles: SubtitleCue[];
};

export const TRACK_IDS: TrackId[] = ["V", "A1", "A2", "A3"];

export function emptyTimeline(): Timeline {
  return { version: 2, tracks: { V: [], A1: [], A2: [], A3: [] }, subtitles: [] };
}

// ---- 时间工具 ----

export function timeToX(t: number, pxPerSec: number): number {
  return t * pxPerSec;
}

export function xToTime(x: number, pxPerSec: number): number {
  return pxPerSec > 0 ? x / pxPerSec : 0;
}

export function snapTime(t: number, grid: number): number {
  if (grid <= 0) return t;
  return Math.round(t / grid) * grid;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

// 时间码 HH:MM:SS:FF
export function formatTimecode(t: number, fps = 24): string {
  const totalFrames = Math.max(0, Math.round(t * fps));
  const frames = totalFrames % fps;
  const totalSeconds = Math.floor(totalFrames / fps);
  const s = totalSeconds % 60;
  const m = Math.floor(totalSeconds / 60) % 60;
  const h = Math.floor(totalSeconds / 3600);
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)}:${pad(frames)}`;
}

// ---- 核心操作 ----

export function clipEnd(c: TimelineClip): number {
  return c.startTime + c.duration;
}

export function timelineDuration(tl: Timeline): number {
  let max = 0;
  for (const track of Object.values(tl.tracks)) {
    for (const c of track) max = Math.max(max, clipEnd(c));
  }
  return max;
}

// 每条轨按 startTime 升序，返回新的 Timeline（纯函数）。
export function sortTracks(tl: Timeline): Timeline {
  const tracks = { ...tl.tracks } as Timeline["tracks"];
  for (const id of TRACK_IDS) {
    tracks[id] = [...tl.tracks[id]].sort((a, b) => a.startTime - b.startTime);
  }
  return { version: 2, tracks, subtitles: tl.subtitles };
}

// 把片段裁剪到 [rangeStart, rangeEnd]，返回相对 range 起点的新片段；无交集返回 null。
export function trimClipToRange(c: TimelineClip, rangeStart: number, rangeEnd: number): TimelineClip | null {
  const cs = c.startTime;
  const ce = c.startTime + c.duration;
  const s = Math.max(cs, rangeStart);
  const e = Math.min(ce, rangeEnd);
  if (e - s < 0.001) return null;
  const offset = s - cs;
  return {
    ...c,
    startTime: s - rangeStart,
    duration: e - s,
    // 图片无源裁剪起点；视频/音频按偏移推进 sourceStart（音频 split 后 sourceStart 非零，必须保留）
    sourceStart: c.kind === "image" ? 0 : (c.sourceStart ?? 0) + offset,
  };
}

// ---- 旧数据迁移 ----
// 旧 EditorClip：{ id, assetId, name, kind:image|video, duration, trimStart, transition:none|fade|black, subtitle, voiceAssetId?, sfxAssetId? }
// 旧 EditorBgm：  { id, assetId, name, volume, loop, fadeIn, fadeOut }
// 旧 EditorData： { clips: EditorClip[]; bgm: EditorBgm[] }
export function migrateEditorData(raw: unknown): Timeline {
  const tl = emptyTimeline();
  if (!raw || typeof raw !== "object") return tl;
  const r = raw as {
    version?: unknown;
    tracks?: unknown;
    subtitles?: unknown;
    clips?: unknown;
    bgm?: unknown;
  };

  // 已经是 v2：容错合并，保证四轨齐全；同时把旧的片段级 subtitle 迁移到独立字幕轨。
  if (r.version === 2 && r.tracks && typeof r.tracks === "object") {
    const t = r.tracks as Partial<Record<TrackId, TimelineClip[]>>;
    const legacyCues: SubtitleCue[] = [];
    const Vraw = Array.isArray(t.V) ? t.V : [];
    const V = Vraw.map((c) => {
      if (typeof c.subtitle === "string" && c.subtitle.trim()) {
        legacyCues.push({
          id: randomUUID(),
          text: c.subtitle.trim(),
          startTime: c.startTime ?? 0,
          duration: c.duration ?? 1,
        });
        const next = { ...c };
        delete next.subtitle;
        return next;
      }
      return c;
    });
    const existing = Array.isArray(r.subtitles) ? (r.subtitles as SubtitleCue[]) : [];
    return {
      version: 2,
      tracks: {
        V,
        A1: Array.isArray(t.A1) ? t.A1 : [],
        A2: Array.isArray(t.A2) ? t.A2 : [],
        A3: Array.isArray(t.A3) ? t.A3 : [],
      },
      subtitles: [...legacyCues, ...existing],
    };
  }

  const clips = Array.isArray(r.clips) ? r.clips : [];
  const bgm = Array.isArray(r.bgm) ? r.bgm : [];
  let t = 0;
  for (const rawClip of clips) {
    const c = (rawClip ?? {}) as Record<string, unknown>;
    const assetId = String(c.assetId ?? "");
    if (!assetId) continue;
    const kind: TimelineClip["kind"] = c.kind === "image" ? "image" : "video";
    const duration = Math.max(1, Number(c.duration) || 1);
    const startTime = t;

    const vClip: TimelineClip = {
      id: String(c.id ?? randomUUID()),
      assetId,
      name: String(c.name ?? "视频"),
      kind,
      trackId: "V",
      startTime,
      duration,
      sourceStart: Math.max(0, Number(c.trimStart) || 0),
    };
    const trans = c.transition as string | undefined;
    if (trans && trans !== "none") {
      vClip.transitionOut = { type: trans as Transition["type"], duration: 0.3 };
    }
    tl.tracks.V.push(vClip);

    // 旧的片段级字幕迁移到独立字幕轨
    if (typeof c.subtitle === "string" && c.subtitle.trim()) {
      tl.subtitles.push({
        id: randomUUID(),
        text: c.subtitle.trim(),
        startTime,
        duration,
      });
    }

    if (c.voiceAssetId) {
      tl.tracks.A1.push({
        id: randomUUID(),
        assetId: String(c.voiceAssetId),
        name: "对白",
        kind: "audio",
        trackId: "A1",
        startTime,
        duration,
        sourceStart: 0,
        parentClipId: vClip.id,
      });
    }
    if (c.sfxAssetId) {
      tl.tracks.A2.push({
        id: randomUUID(),
        assetId: String(c.sfxAssetId),
        name: "音效",
        kind: "audio",
        trackId: "A2",
        startTime,
        duration,
        sourceStart: 0,
        parentClipId: vClip.id,
      });
    }

    t += duration;
  }

  const total = t;
  for (const rawBgm of bgm) {
    const b = (rawBgm ?? {}) as Record<string, unknown>;
    const assetId = String(b.assetId ?? "");
    if (!assetId) continue;
    tl.tracks.A3.push({
      id: String(b.id ?? randomUUID()),
      assetId,
      name: String(b.name ?? "BGM"),
      kind: "audio",
      trackId: "A3",
      startTime: 0,
      duration: total || 1,
      sourceStart: 0,
      autoFill: true,
      volume: typeof b.volume === "number" ? b.volume : 0.6,
      loop: !!b.loop,
      fadeIn: typeof b.fadeIn === "number" && b.fadeIn > 0 ? b.fadeIn : undefined,
      fadeOut: typeof b.fadeOut === "number" && b.fadeOut > 0 ? b.fadeOut : undefined,
    });
  }

  return tl;
}
