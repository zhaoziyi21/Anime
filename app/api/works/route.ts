import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";

export async function GET(req: Request) {
  // 公开作品浏览无需登录（未登录可看「更多推荐」广场）
  const sort = new URL(req.url).searchParams.get("sort") || "hot";
  const works = await db.work.findMany({
    where: { isPublic: true, status: "published" },
    include: {
      user: { select: { account: true } },
      _count: { select: { favorites: true } },
    },
    orderBy:
      sort === "latest"
        ? { createdAt: "desc" }
        : { favorites: { _count: "desc" } },
    take: 100,
  });
  return NextResponse.json({ works });
}

const publishSchema = z.object({
  canvasId: z.string().optional(),
  title: z.string().trim().min(1, "请输入作品名称").max(64),
  description: z.string().trim().max(500).default(""),
  coverAssetId: z.string().optional(),
  mp4AssetId: z.string().optional(),
  isPublic: z.boolean().default(false),
  duration: z.number().int().default(0),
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
  const parsed = publishSchema.safeParse(body);
  if (!parsed.success) return jsonError("参数错误", 400);

  const work = await db.work.create({
    data: {
      userId: user.id,
      ...parsed.data,
    },
  });
  return NextResponse.json({ work });
}
