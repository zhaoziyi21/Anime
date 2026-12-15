import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";
import { deleteFile } from "@/lib/storage";

// 保存生成产物到资产库（hidden 置为可见，引用式，不复制文件）；同时支持重命名
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const { id } = await params;
  const asset = await db.asset.findFirst({
    where: { id, userId: user.id },
    select: { id: true },
  });
  if (!asset) return jsonError("资产不存在", 404);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError("请求格式错误", 400);
  }
  const { hidden, name } = (body ?? {}) as { hidden?: boolean; name?: string };

  const data: { hidden?: boolean; name?: string } = {};
  if (typeof hidden === "boolean") data.hidden = hidden;
  if (typeof name === "string") {
    const trimmed = name.trim();
    if (!trimmed) return jsonError("名称不能为空", 400);
    if (trimmed.length > 255) return jsonError("名称过长", 400);
    data.name = trimmed;
  }

  const updated = await db.asset.update({
    where: { id: asset.id },
    data,
    include: { categories: { include: { category: true } } },
  });

  return NextResponse.json({ asset: updated });
}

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
