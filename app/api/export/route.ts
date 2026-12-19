import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";

const clipSchema = z.object({
  kind: z.enum(["image", "video"]),
  assetId: z.string().min(1),
  duration: z.number().min(1).max(60),
  trimStart: z.number().min(0).max(60).optional(),
  muted: z.boolean().optional(),
  transition: z.enum(["none", "fade", "black", "crossfade"]).optional(),
  transitionDuration: z.number().min(0.1).max(60).optional(),
});

const subtitleCueSchema = z.object({
  startTime: z.number().min(0),
  duration: z.number().min(0.1).max(600),
  text: z.string(),
});

const bgmSchema = z.object({
  assetId: z.string().min(1),
  volume: z.number().min(0).max(1).optional(),
  loop: z.boolean().optional(),
  fadeIn: z.number().min(0).max(60).optional(),
  fadeOut: z.number().min(0).max(60).optional(),
  startTime: z.number().min(0).optional(),
  duration: z.number().min(0.1).max(600).optional(),
  sourceStart: z.number().min(0).optional(),
});

const audioClipSchema = z.object({
  assetId: z.string().min(1),
  startTime: z.number().min(0),
  duration: z.number().min(0.1).max(600),
  sourceStart: z.number().min(0).optional(),
});

const schema = z.object({
  title: z.string().trim().max(64).optional(),
  width: z.number().int().positive().max(4096).optional(),
  height: z.number().int().positive().max(4096).optional(),
  clips: z.array(clipSchema).min(1),
  voice: z.array(audioClipSchema).optional(),
  sfx: z.array(audioClipSchema).optional(),
  bgm: z.array(bgmSchema).optional(),
  subtitles: z.array(subtitleCueSchema).optional(),
  burnSubtitle: z.boolean().optional(),
});

export async function POST(req: Request) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError("请求格式错误", 400);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return jsonError("剪辑数据格式错误", 400);

  const { clips, voice, sfx, bgm } = parsed.data;
  const ids = [
    ...clips.map((c) => c.assetId),
    ...(voice ?? []).map((v) => v.assetId),
    ...(sfx ?? []).map((s) => s.assetId),
    ...(bgm ?? []).map((b) => b.assetId),
  ];
  const owned = await db.asset.findMany({
    where: { id: { in: [...new Set(ids)] }, userId: user.id },
    select: { id: true },
  });
  const ownedSet = new Set(owned.map((a) => a.id));
  if (ids.some((id) => !ownedSet.has(id))) return jsonError("素材不存在", 400);

  // 导出不计费（本地 ffmpeg 合成）
  const job = await db.job.create({
    data: {
      userId: user.id,
      type: "EXPORT",
      modelId: "ffmpeg",
      payload: JSON.stringify(parsed.data),
      costCents: 0,
    },
  });

  return NextResponse.json({ job: { id: job.id, status: job.status } });
}
