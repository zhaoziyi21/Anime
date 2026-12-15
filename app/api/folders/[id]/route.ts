import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";

// 删除文件夹（项目 folderId 置空，不删项目）
export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const { id } = await params;
  const folder = await db.folder.findFirst({ where: { id, userId: user.id } });
  if (!folder) return jsonError("文件夹不存在", 404);

  await db.folder.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
