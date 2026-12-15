import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";
import { deleteFile } from "@/lib/storage";

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const { id } = await params;
  const asset = await db.asset.findFirst({
    where: { id, userId: user.id },
    select: { id: true, path: true },
  });
  if (!asset) return jsonError("资产不存在", 404);

  await db.asset.delete({ where: { id: asset.id } });
  await deleteFile(asset.path);

  return NextResponse.json({ ok: true });
}
