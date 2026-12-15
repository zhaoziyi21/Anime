import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";

const clipSchema = z.object({
  kind: z.enum(["image", "video"]),
  assetId: z.string().min(1),
  duration: z.number().min(1).max(60),
  subtitle: z.string().optional(),
  voiceAssetId: z.string().optional(),
  sfxAssetId: z.string().optional(),
  transition: z.enum(["none", "fade", "black"]).optional(),
});

const bgmSchema = z.object({
  assetId: z.string().min(1),
  volume: z.number().min(0).max(1).optional(),
  loop: z.boolean().optional(),
  fadeIn: z.number().min(0).max(60).optional(),
  fadeOut: z.number().min(0).max(60).optional(),
});

const schema = z.object({
  title: z.string().trim().max(64).optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  clips: z.array(clipSchema).min(1),
  bgm: z.array(bgmSchema).optional(),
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

  const { clips, bgm } = parsed.data;
  const ids = [
    ...clips.map((c) => c.assetId),
    ...clips.map((c) => c.voiceAssetId).filter((x): x is string => !!x),
    ...clips.map((c) => c.sfxAssetId).filter((x): x is string => !!x),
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
