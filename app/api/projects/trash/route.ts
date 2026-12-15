import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";

// 一键清空回收站（彻底删除所有已删除项目）
export async function DELETE() {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  await db.project.deleteMany({
    where: { userId: user.id, deletedAt: { not: null } },
  });
  return NextResponse.json({ ok: true });
}
