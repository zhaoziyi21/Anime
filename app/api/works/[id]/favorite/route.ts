import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";

// 收藏/取消收藏切换
export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const { id } = await params;
  const work = await db.work.findFirst({ where: { id, isPublic: true } });
  if (!work) return jsonError("作品不存在", 404);

  const existing = await db.favorite.findUnique({
    where: { userId_workId: { userId: user.id, workId: id } },
  });

  if (existing) {
    await db.favorite.delete({ where: { id: existing.id } });
    return NextResponse.json({ favorited: false });
  }
  await db.favorite.create({ data: { userId: user.id, workId: id } });
  return NextResponse.json({ favorited: true });
}
