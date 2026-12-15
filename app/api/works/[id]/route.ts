import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const { id } = await params;
  const work = await db.work.findFirst({
    where: { id, OR: [{ userId: user.id }, { isPublic: true }] },
    include: {
      user: { select: { account: true } },
      _count: { select: { favorites: true } },
    },
  });
  if (!work) return jsonError("作品不存在", 404);

  const faved = await db.favorite.findUnique({
    where: { userId_workId: { userId: user.id, workId: id } },
  });

  return NextResponse.json({ work, favorited: !!faved });
}

const updateSchema = z.object({
  title: z.string().trim().min(1).max(64).optional(),
  description: z.string().trim().max(500).optional(),
  isPublic: z.boolean().optional(),
  status: z.enum(["published", "unpublished"]).optional(),
  coverAssetId: z.string().nullable().optional(),
  mp4AssetId: z.string().nullable().optional(),
});

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const { id } = await params;
  const work = await db.work.findFirst({ where: { id, userId: user.id } });
  if (!work) return jsonError("作品不存在", 404);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError("请求格式错误", 400);
  }
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) return jsonError("参数错误", 400);

  const updated = await db.work.update({ where: { id }, data: { ...parsed.data } });
  return NextResponse.json({ work: updated });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const { id } = await params;
  const work = await db.work.findFirst({ where: { id, userId: user.id } });
  if (!work) return jsonError("作品不存在", 404);

  await db.work.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
