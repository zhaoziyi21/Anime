import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";

// 批量软删除项目（移入回收站）
export async function DELETE(req: Request) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError("请求格式错误", 400);
  }
  const parsed = z.object({ ids: z.array(z.string()).min(1) }).safeParse(body);
  if (!parsed.success) return jsonError("参数错误", 400);

  const owned = await db.project.findMany({
    where: { id: { in: parsed.data.ids }, userId: user.id, deletedAt: null },
    select: { id: true },
  });
  if (owned.length) {
    await db.project.updateMany({
      where: { id: { in: owned.map((p) => p.id) } },
      data: { deletedAt: new Date() },
    });
  }
  return NextResponse.json({ ok: true, count: owned.length });
}
