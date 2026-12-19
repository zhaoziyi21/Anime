import { mkdtemp, writeFile, mkdir, stat, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { existsSync } from "node:fs";
import { db } from "@/lib/db";
import { runFfmpeg } from "@/lib/ffmpeg";
import { newStoragePath, absPath, saveFile } from "@/lib/storage";
import { createZip } from "@/lib/zip";

// 剪辑器导出：视频轨（图片/视频片段）+ 对白/音效 + BGM 多轨混音 + 转场 + 字幕烧录 + AI 角标。
// 说明：zip 打包画布源文件依赖归档库，后续单独实现。

export type ExportClip = {
  kind: "image" | "video";
  assetId: string;
  duration: number; // image：显示时长；video：截取时长
  trimStart?: number; // video：源视频裁剪起点（秒）
  muted?: boolean; // true 表示去掉该段视频原声
  transition?: "none" | "fade" | "black" | "crossfade"; // 到下一镜的转场
  transitionDuration?: number; // crossfade 重叠时长（秒）
};

export type ExportBgm = {
  assetId: string;
  volume?: number; // 0..1
  loop?: boolean;
  fadeIn?: number; // 秒
  fadeOut?: number;
  startTime?: number; // 秒（默认 0）
  duration?: number; // 秒（缺省铺满整条时间线）
  sourceStart?: number; // 源音频裁剪起点（秒）
};

// 独立音频片段（对白 A1 / 音效 A2），带时间轴定位。
export type ExportAudioClip = {
  assetId: string;
  startTime: number; // 秒
  duration: number; // 秒
  sourceStart?: number; // 源音频裁剪起点（秒）
};

// 独立字幕轨的一条字幕（绝对时间定位）。
export type ExportSubtitleCue = {
  startTime: number; // 秒
  duration: number; // 秒
  text: string;
};

export type ExportPayload = {
  title?: string;
  width?: number;
  height?: number;
  clips: ExportClip[];
  voice?: ExportAudioClip[]; // 对白轨 A1
  sfx?: ExportAudioClip[]; // 音效轨 A2
  bgm?: ExportBgm[];
  subtitles?: ExportSubtitleCue[]; // 独立字幕轨
  burnSubtitle?: boolean; // 是否烧录字幕（默认 true；false = 去掉字幕，字幕数据仍打包进 zip）
};

function fmtSrtTime(seconds: number): string {
  const ms = Math.round(seconds * 1000);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const milli = ms % 1000;
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(milli, 3)}`;
}

// 计算相邻片段之间的 crossfade 重叠时长（非 crossfade 为 0）。返回长度为 N-1 的数组。
function crossfadeDurations(clips: ExportClip[]): number[] {
  const overlaps: number[] = [];
  for (let i = 0; i < clips.length - 1; i++) {
    const trans = clips[i].transition;
    if (trans === "crossfade") {
      const d = Math.min(
        clips[i].transitionDuration ?? 0.5,
        Math.max(1, clips[i].duration),
        Math.max(1, clips[i + 1].duration),
      );
      overlaps.push(Math.max(0.001, d));
    } else {
      overlaps.push(0);
    }
  }
  return overlaps;
}

export function buildSrt(cues: ExportSubtitleCue[]): string {
  return cues
    .filter((c) => (c.text ?? "").trim().length > 0 && c.duration > 0)
    .sort((a, b) => a.startTime - b.startTime)
    .map(
      (c, i) =>
        `${i + 1}\n${fmtSrtTime(c.startTime)} --> ${fmtSrtTime(c.startTime + c.duration)}\n${c.text.trim()}\n`,
    )
    .join("\n");
}

function pickFont(): string | null {
  const candidates = [
    "C:/Windows/Fonts/arial.ttf",
    "C:/Windows/Fonts/msyh.ttc",
    "C:/Windows/Fonts/simhei.ttf",
  ];
  return candidates.find((f) => existsSync(f)) ?? null;
}

// ffmpeg filter 参数中的路径转义：反斜杠转正斜杠、冒号转义，供 subtitles/drawtext 使用
function escapeFilterPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/:/g, "\\:");
}

// 探测文件是否含音频流：`ffmpeg -i` 无输出会打印流信息到 stderr 并报错，据此判断。
async function hasAudioStream(filePath: string): Promise<boolean> {
  try {
    await runFfmpeg(["-hide_banner", "-i", filePath]);
    return false;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return /Audio:\s/.test(msg);
  }
}

type AudioIn = {
  inputIdx: number;
  startMs: number;
  volume: number;
  fadeIn?: number;
  fadeOut?: number;
  durationSec?: number; // 片段时长（对白/音效按此裁剪）
  sourceStartSec?: number; // 源音频裁剪起点
};

function buildFilterGraph(
  clipVideoIdx: number[], // 每个 clip 对应的视频输入下标
  clips: ExportClip[],
  voice: { inputIdx: number; startTime: number; duration: number; sourceStart: number }[],
  sfx: { inputIdx: number; startTime: number; duration: number; sourceStart: number }[],
  bgmIdx: { inputIdx: number; bgm: ExportBgm }[],
  srtFile: string,
  burnSubtitle: boolean,
  width: number,
  height: number,
  clipHasAudio: boolean[], // 每个 clip 的源文件是否含音频流（与 clips 对齐）
): { filters: string[]; hasAudio: boolean } {
  const overlaps = crossfadeDurations(clips);
  const total =
    clips.reduce((s, c) => s + Math.max(1, c.duration), 0) - overlaps.reduce((a, b) => a + b, 0);
  const durOf = (c: ExportClip) => Math.max(1, c.duration);
  const filters: string[] = [];

  // 视频分支：逐段归一化，再按顺序 concat / xfade 拼接
  clips.forEach((c, i) => {
    const dur = durOf(c);
    const label = `[${clipVideoIdx[i]}:v]`;
    const parts = [
      `scale=${width}:${height}:force_original_aspect_ratio=decrease`,
      `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2`,
      "setsar=1",
      "fps=24",
      "format=yuv420p",
    ];
    if (c.kind === "video") {
      const start = c.trimStart ?? 0;
      // 补齐到声明时长：源不足时克隆末帧，保证字幕/音频按 dur 对齐不漂移
      parts.push(
        `trim=start=${start}:duration=${dur}`,
        "setpts=PTS-STARTPTS",
        `tpad=stop_mode=clone:stop_duration=${dur}`,
        `trim=start=0:duration=${dur}`,
      );
    }
    // fade/black：仍为片段自身的淡入/淡出到黑；crossfade 由下方 xfade 处理，不再叠加 per-clip fade
    if (c.transition === "fade" || c.transition === "black") {
      parts.push(`fade=t=in:st=0:d=0.3`, `fade=t=out:st=${Math.max(0, dur - 0.3).toFixed(2)}:d=0.3`);
    }
    filters.push(`${label}${parts.join(",")}[fv${i}]`);
  });

  let vStream = `[fv0]`;
  let accDuration = durOf(clips[0]);
  for (let i = 1; i < clips.length; i++) {
    const d = overlaps[i - 1];
    if (d > 0) {
      const offset = Math.max(0, accDuration - d);
      filters.push(
        `${vStream}[fv${i}]xfade=transition=fade:duration=${d.toFixed(2)}:offset=${offset.toFixed(2)}[x${i}]`,
      );
      vStream = `[x${i}]`;
      accDuration = accDuration + durOf(clips[i]) - d;
    } else {
      filters.push(`${vStream}[fv${i}]concat=n=2:v=1:a=0[x${i}]`);
      vStream = `[x${i}]`;
      accDuration = accDuration + durOf(clips[i]);
    }
  }
  let vAfter = vStream;
  if (burnSubtitle) {
    filters.push(`${vAfter}subtitles=filename='${escapeFilterPath(srtFile)}'[ss]`);
    vAfter = "[ss]";
  }

  const font = pickFont();
  if (font) {
    const f = font.replace(/:/g, "\\:");
    filters.push(
      `${vAfter}drawtext=fontfile='${f}':text='AI Generated':fontcolor=white:fontsize=22:box=1:boxcolor=black@0.5:x=w-tw-24:y=h-th-24[outv]`,
    );
  } else {
    filters.push(`${vAfter}null[outv]`);
  }

  // 音频分支
  // crossfade 会让后续片段提前（压缩时间线），需按片段前的累计重叠左移对白/音效起点。
  const cumOverlap: number[] = [];
  {
    let acc = 0;
    for (let i = 0; i < clips.length; i++) {
      cumOverlap.push(acc);
      if (i < overlaps.length) acc += overlaps[i];
    }
  }
  const adjustStart = (st: number): number => {
    let clipIdx = clips.length - 1;
    let oldStart = 0;
    for (let i = 0; i < clips.length; i++) {
      const d = durOf(clips[i]);
      if (st < oldStart + d) {
        clipIdx = i;
        break;
      }
      oldStart += d;
    }
    return st - (cumOverlap[clipIdx] ?? 0);
  };

  const audios: AudioIn[] = [];
  for (const v of voice)
    audios.push({
      inputIdx: v.inputIdx,
      startMs: Math.round(adjustStart(v.startTime) * 1000),
      volume: 1,
      durationSec: v.duration,
      sourceStartSec: v.sourceStart,
    });
  for (const s of sfx)
    audios.push({
      inputIdx: s.inputIdx,
      startMs: Math.round(adjustStart(s.startTime) * 1000),
      volume: 1,
      durationSec: s.duration,
      sourceStartSec: s.sourceStart,
    });
  for (const b of bgmIdx) {
    audios.push({
      inputIdx: b.inputIdx,
      startMs: Math.round(adjustStart(b.bgm.startTime ?? 0) * 1000),
      volume: b.bgm.volume ?? 0.6,
      fadeIn: b.bgm.fadeIn,
      fadeOut: b.bgm.fadeOut,
      durationSec: b.bgm.duration,
      sourceStartSec: b.bgm.sourceStart,
    });
  }

  // 视频片段原声：作为普通音频轨参与混音（muted 或源无音轨则跳过）
  let uncompressedStart = 0;
  clips.forEach((c, i) => {
    const dur = durOf(c);
    if (c.kind === "video" && !c.muted && clipHasAudio[i]) {
      audios.push({
        inputIdx: clipVideoIdx[i],
        startMs: Math.round(adjustStart(uncompressedStart) * 1000),
        volume: 1,
        durationSec: dur,
        sourceStartSec: c.trimStart ?? 0,
      });
    }
    uncompressedStart += dur;
  });

  const aLabels: string[] = [];
  audios.forEach((a, k) => {
    const chain: string[] = [];
    if (a.durationSec != null) {
      chain.push(
        `atrim=start=${(a.sourceStartSec ?? 0).toFixed(2)}:duration=${a.durationSec.toFixed(2)}`,
        "asetpts=PTS-STARTPTS",
      );
    }
    chain.push(`aformat=sample_rates=44100:channel_layouts=stereo`);
    if (a.startMs > 0) {
      // 旧版 ffmpeg 无 all 选项：立体声需给两个声道各自的延迟
      chain.push(`adelay=delays=${a.startMs}|${a.startMs}`);
    }
    chain.push(`volume=${a.volume}`);
    if (a.fadeIn) chain.push(`afade=t=in:st=0:d=${a.fadeIn}`);
    if (a.fadeOut) {
      // 淡出应相对该音频自身的结束点（定位后的 BGM 结束点可能早于整条时间线终点）
      const audioEnd = a.startMs / 1000 + (a.durationSec ?? total);
      const fadeStart = Math.max(0, audioEnd - (a.fadeOut ?? 0));
      chain.push(`afade=t=out:st=${fadeStart.toFixed(2)}:d=${a.fadeOut}`);
    }
    chain.push(`atrim=0:${total.toFixed(2)}`);
    filters.push(`[${a.inputIdx}:a]${chain.join(",")}[am${k}]`);
    aLabels.push(`[am${k}]`);
  });

  const hasAudio = audios.length > 0;
  if (hasAudio) {
    filters.push(`${aLabels.join("")}amix=inputs=${aLabels.length}:duration=longest:dropout_transition=0[outa]`);
  }

  return { filters, hasAudio };
}

export async function processExportJob(jobId: string): Promise<void> {
  // 原子认领：仅 QUEUED → RUNNING，避免多 worker 重复处理，且运行中不可再被取消回写
  const claimed = await db.job.updateMany({
    where: { id: jobId, status: "QUEUED" },
    data: { status: "RUNNING", claimedAt: new Date(), progress: 10 },
  });
  if (claimed.count === 0) return;

  const job = await db.job.findUnique({ where: { id: jobId } });
  if (!job) return;
  let dir: string | undefined;
  let outRel: string | undefined;
  try {
    const payload = JSON.parse(job.payload) as ExportPayload;
    const clips = payload.clips ?? [];
    if (!clips.length) throw new Error("无剪辑素材");

    const width = payload.width ?? 1280;
    const height = payload.height ?? 720;
    const title = payload.title ?? "AnimeAI";

    // 组装 ffmpeg 输入：先视频（每镜），再对白/音效（A1/A2），最后 BGM（A3）
    const args: string[] = [];
    const clipVideoIdx: number[] = [];
    const clipHasAudio: boolean[] = [];
    let inputIdx = 0;

    for (const c of clips) {
      const asset = await db.asset.findFirst({
        where: { id: c.assetId, userId: job.userId },
      });
      if (!asset) throw new Error(`素材不存在: ${c.assetId}`);
      if (c.kind === "image") {
        args.push("-loop", "1", "-t", String(Math.max(1, c.duration)), "-i", absPath(asset.path));
        clipHasAudio.push(false);
      } else {
        args.push("-i", absPath(asset.path));
        // 仅当保留原声时才探测源是否有音频流，避免对无音轨视频引用 [idx:a] 导致 ffmpeg 报错
        clipHasAudio.push(!c.muted && (await hasAudioStream(absPath(asset.path))));
      }
      clipVideoIdx.push(inputIdx++);
    }

    const addAudioClips = async (list: ExportAudioClip[] | undefined) => {
      const out: { inputIdx: number; startTime: number; duration: number; sourceStart: number }[] = [];
      for (const v of list ?? []) {
        const a = await db.asset.findFirst({ where: { id: v.assetId, userId: job.userId } });
        if (!a) continue;
        args.push("-i", absPath(a.path));
        out.push({ inputIdx: inputIdx++, startTime: v.startTime, duration: v.duration, sourceStart: v.sourceStart ?? 0 });
      }
      return out;
    };
    const voice = await addAudioClips(payload.voice);
    const sfx = await addAudioClips(payload.sfx);

    const bgmIdx: { inputIdx: number; bgm: ExportBgm }[] = [];
    for (const b of payload.bgm ?? []) {
      const a = await db.asset.findFirst({ where: { id: b.assetId, userId: job.userId } });
      if (!a) continue;
      if (b.loop) args.push("-stream_loop", "-1");
      args.push("-i", absPath(a.path));
      bgmIdx.push({ inputIdx: inputIdx++, bgm: b });
    }

    dir = await mkdtemp(path.join(tmpdir(), "anime-export-"));
    const srt = buildSrt(payload.subtitles ?? []);
    // 无字幕时 buildSrt 返回空串；空 .srt 会让 ffmpeg subtitles 滤镜报「Unable to open」，
    // 因此只有存在字幕内容时才写文件并烧录（否则直接跳过字幕滤镜）。
    const hasSubtitle = srt.trim().length > 0;
    const srtFile = path.join(dir, "subs.srt");
    if (hasSubtitle) {
      await writeFile(srtFile, srt, "utf8");
    }

    const { filters, hasAudio } = buildFilterGraph(
      clipVideoIdx,
      clips,
      voice,
      sfx,
      bgmIdx,
      srtFile,
      hasSubtitle && payload.burnSubtitle !== false,
      width,
      height,
      clipHasAudio,
    );

    outRel = newStoragePath(job.userId, "mp4");
    const outAbs = absPath(outRel);
    await mkdir(path.dirname(outAbs), { recursive: true });

    await db.job.update({ where: { id: jobId }, data: { progress: 50 } });

    args.push("-filter_complex", filters.join(";"));
    args.push("-map", "[outv]");
    if (hasAudio) args.push("-map", "[outa]", "-c:a", "aac", "-b:a", "192k");
    args.push("-c:v", "libx264", "-preset", "medium", "-pix_fmt", "yuv420p");
    args.push("-metadata", "comment=AI-generated=true");
    args.push("-metadata", `title=${title}`);
    args.push("-y", outAbs);

    await runFfmpeg(args, { cwd: dir });

    // 注：运行中不可取消（/api/jobs/[id] 仅允许 QUEUED→CANCELLED），
    // 故无需在此检查 CANCELLED；直接进入产物落盘。

    const size = (await stat(outAbs)).size;
    const asset = await db.asset.create({
      data: {
        userId: job.userId,
        name: `${title}.mp4`,
        mimeType: "video/mp4",
        kind: "VIDEO",
        ext: "mp4",
        size,
        path: outRel,
        hidden: false,
      },
    });

    // 打包 zip（剪辑源文件 + 字幕）
    const zipBuf = createZip([
      { name: "timeline.json", data: Buffer.from(JSON.stringify(payload, null, 2), "utf8") },
      { name: "subs.srt", data: Buffer.from(srt, "utf8") },
    ]);
    const zipRel = newStoragePath(job.userId, "zip");
    await saveFile(zipRel, zipBuf);
    const zipAsset = await db.asset.create({
      data: {
        userId: job.userId,
        name: `${title}.zip`,
        mimeType: "application/zip",
        kind: "TEXT",
        ext: "zip",
        size: zipBuf.length,
        path: zipRel,
        hidden: false,
      },
    });

    await db.job.update({
      where: { id: jobId },
      data: {
        status: "SUCCESS",
        progress: 100,
        result: JSON.stringify({ mp4AssetId: asset.id, zipAssetId: zipAsset.id }),
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "导出失败";
    if (outRel) await rm(absPath(outRel), { force: true }).catch(() => {});
    await db.job.update({
      where: { id: jobId },
      data: { status: "FAILED", error: msg },
    });
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
