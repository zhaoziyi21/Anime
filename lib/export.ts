import { mkdtemp, writeFile, mkdir, stat } from "node:fs/promises";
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
  subtitle?: string;
  voiceAssetId?: string; // 对白轨 A1
  sfxAssetId?: string; // 音效轨 A3
  transition?: "none" | "fade" | "black"; // 到下一镜的转场（简化为淡入/淡出）
};

export type ExportBgm = {
  assetId: string;
  volume?: number; // 0..1
  loop?: boolean;
  fadeIn?: number; // 秒
  fadeOut?: number;
};

export type ExportPayload = {
  title?: string;
  width?: number;
  height?: number;
  clips: ExportClip[];
  bgm?: ExportBgm[];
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

export function buildSrt(clips: ExportClip[]): string {
  let t = 0;
  let seq = 0;
  const parts: string[] = [];
  clips.forEach((c) => {
    const dur = Math.max(1, c.duration);
    const lines = (c.subtitle ?? "")
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    if (lines.length) {
      const totalChars = lines.reduce((s, l) => s + Math.max(1, l.length), 0);
      let lt = t;
      for (const line of lines) {
        const lineDur = (Math.max(1, line.length) / totalChars) * dur;
        seq += 1;
        parts.push(
          `${seq}\n${fmtSrtTime(lt)} --> ${fmtSrtTime(lt + lineDur)}\n${line}\n`,
        );
        lt += lineDur;
      }
    }
    t += dur;
  });
  return parts.join("\n");
}

function pickFont(): string | null {
  const candidates = [
    "C:/Windows/Fonts/arial.ttf",
    "C:/Windows/Fonts/msyh.ttc",
    "C:/Windows/Fonts/simhei.ttf",
  ];
  return candidates.find((f) => existsSync(f)) ?? null;
}

type AudioIn = { inputIdx: number; startMs: number; volume: number; fadeIn?: number; fadeOut?: number };

function buildFilterGraph(
  clipVideoIdx: number[], // 每个 clip 对应的视频输入下标
  clips: ExportClip[],
  voiceIdx: (number | undefined)[],
  sfxIdx: (number | undefined)[],
  bgmIdx: { inputIdx: number; bgm: ExportBgm }[],
  srtFile: string,
  width: number,
  height: number,
  title: string,
): { filters: string[]; hasAudio: boolean } {
  const total = clips.reduce((s, c) => s + Math.max(1, c.duration), 0);
  const filters: string[] = [];

  // 视频分支
  const vid: string[] = [];
  let cursor = 0;
  clips.forEach((c, i) => {
    const dur = Math.max(1, c.duration);
    const label = `[${clipVideoIdx[i]}:v]`;
    const parts = [
      `scale=${width}:${height}:force_original_aspect_ratio=decrease`,
      `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2`,
      "setsar=1",
      "fps=24",
      "format=yuv420p",
    ];
    if (c.kind === "video") {
      parts.push(`trim=duration=${dur}`, "setpts=PTS-STARTPTS");
    }
    if (c.transition === "fade" || c.transition === "black") {
      parts.push(`fade=t=in:st=0:d=0.3`, `fade=t=out:st=${Math.max(0, dur - 0.3).toFixed(2)}:d=0.3`);
    }
    filters.push(`${label}${parts.join(",")}[fv${i}]`);
    vid.push(`[fv${i}]`);
    cursor += dur;
  });
  filters.push(`${vid.join("")}concat=n=${clips.length}:v=1:a=0[cc]`);
  filters.push(`[cc]subtitles=${srtFile}[ss]`);

  const font = pickFont();
  if (font) {
    const f = font.replace(/:/g, "\\:");
    filters.push(
      `[ss]drawtext=fontfile='${f}':text='AI Generated':fontcolor=white:fontsize=22:box=1:boxcolor=black@0.5:x=w-tw-24:y=h-th-24[outv]`,
    );
  } else {
    filters.push(`[ss]null[outv]`);
  }

  // 音频分支
  const audios: AudioIn[] = [];
  let t = 0;
  clips.forEach((c, i) => {
    const startMs = Math.round(t * 1000);
    if (voiceIdx[i] !== undefined) audios.push({ inputIdx: voiceIdx[i]!, startMs, volume: 1 });
    if (sfxIdx[i] !== undefined) audios.push({ inputIdx: sfxIdx[i]!, startMs, volume: 1 });
    t += Math.max(1, c.duration);
  });
  for (const b of bgmIdx) {
    audios.push({
      inputIdx: b.inputIdx,
      startMs: 0,
      volume: b.bgm.volume ?? 0.6,
      fadeIn: b.bgm.fadeIn,
      fadeOut: b.bgm.fadeOut,
    });
  }

  const aLabels: string[] = [];
  audios.forEach((a, k) => {
    const chain = [
      `aformat=sample_rates=44100:channel_layouts=stereo`,
      `adelay=delays=${a.startMs}:all=1`,
      `volume=${a.volume}`,
    ];
    if (a.fadeIn) chain.push(`afade=t=in:st=0:d=${a.fadeIn}`);
    if (a.fadeOut) chain.push(`afade=t=out:st=${Math.max(0, total - (a.fadeOut ?? 0)).toFixed(2)}:d=${a.fadeOut}`);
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
  const job = await db.job.findUnique({ where: { id: jobId } });
  if (!job) return;
  try {
    const payload = JSON.parse(job.payload) as ExportPayload;
    const clips = payload.clips ?? [];
    if (!clips.length) throw new Error("无剪辑素材");

    const width = payload.width ?? 1280;
    const height = payload.height ?? 720;
    const title = payload.title ?? "AnimeAI";

    // 组装 ffmpeg 输入：先视频（每镜），再音频（对白/音效/BGM）
    const args: string[] = [];
    const clipVideoIdx: number[] = [];
    const voiceIdx: (number | undefined)[] = [];
    const sfxIdx: (number | undefined)[] = [];
    let inputIdx = 0;

    for (const c of clips) {
      const asset = await db.asset.findFirst({
        where: { id: c.assetId, userId: job.userId },
      });
      if (!asset) throw new Error(`素材不存在: ${c.assetId}`);
      if (c.kind === "image") {
        args.push("-loop", "1", "-t", String(Math.max(1, c.duration)), "-i", absPath(asset.path));
      } else {
        args.push("-i", absPath(asset.path));
      }
      clipVideoIdx.push(inputIdx++);

      const addAudio = async (assetId: string | undefined): Promise<number | undefined> => {
        if (!assetId) return undefined;
        const a = await db.asset.findFirst({ where: { id: assetId, userId: job.userId } });
        if (!a) return undefined;
        args.push("-i", absPath(a.path));
        return inputIdx++;
      };
      voiceIdx.push(await addAudio(c.voiceAssetId));
      sfxIdx.push(await addAudio(c.sfxAssetId));
    }

    const bgmIdx: { inputIdx: number; bgm: ExportBgm }[] = [];
    for (const b of payload.bgm ?? []) {
      const a = await db.asset.findFirst({ where: { id: b.assetId, userId: job.userId } });
      if (!a) continue;
      if (b.loop) args.push("-stream_loop", "-1");
      args.push("-i", absPath(a.path));
      bgmIdx.push({ inputIdx: inputIdx++, bgm: b });
    }

    const dir = await mkdtemp(path.join(tmpdir(), "anime-export-"));
    const srt = buildSrt(clips);
    const srtFile = "subs.srt";
    await writeFile(path.join(dir, srtFile), srt, "utf8");

    const { filters, hasAudio } = buildFilterGraph(
      clipVideoIdx,
      clips,
      voiceIdx,
      sfxIdx,
      bgmIdx,
      srtFile,
      width,
      height,
      title,
    );

    const outRel = newStoragePath(job.userId, "mp4");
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
    await db.job.update({
      where: { id: jobId },
      data: { status: "FAILED", error: msg },
    });
  }
}
