import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";
import { detectFile, MAX_FILE_SIZE } from "@/lib/files";
import { newStoragePath, saveFile } from "@/lib/storage";

export async function GET(req: Request) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const url = new URL(req.url);
  const search = url.searchParams.get("search")?.trim() ?? "";
  const categoryId = url.searchParams.get("categoryId") ?? "";
  const kind = url.searchParams.get("kind") ?? "";
  const includeHidden = url.searchParams.get("includeHidden") === "1";

  const where: Record<string, unknown> = {
    userId: user.id,
    ...(includeHidden ? {} : { hidden: false }),
  };
  if (search) where.name = { contains: search };
  if (kind) where.kind = kind;
  if (categoryId) where.categories = { some: { categoryId } };

  const assets = await db.asset.findMany({
    where,
    orderBy: { createdAt: "desc" },
    include: { categories: { include: { category: true } } },
  });

  return NextResponse.json({ assets });
}

export async function POST(req: Request) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const form = await req.formData();
  const file = form.get("file");
  const catRaw = form.get("categoryIds");

  if (!(file instanceof File)) return jsonError("缺少文件", 400);

  const info = detectFile(file.name);
  if (!info) return jsonError("不支持的文件类型", 400);
  if (file.size > MAX_FILE_SIZE) return jsonError("文件超过 200MB", 400);

  let categoryIds: string[] = [];
  if (typeof catRaw === "string" && catRaw.trim()) {
    try {
      categoryIds = JSON.parse(catRaw);
    } catch {
      return jsonError("分类参数错误", 400);
    }
  }
  // 校验分类归属，防止跨用户绑定
  if (categoryIds.length) {
    const owned = await db.category.findMany({
      where: { id: { in: categoryIds }, userId: user.id },
      select: { id: true },
    });
    categoryIds = owned.map((c) => c.id);
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const relPath = newStoragePath(user.id, info.ext);
  await saveFile(relPath, buffer);

  const asset = await db.asset.create({
    data: {
      userId: user.id,
      name: file.name,
      mimeType: info.mime,
      kind: info.kind,
      ext: info.ext,
      size: file.size,
      path: relPath,
      categories: categoryIds.length
        ? { create: categoryIds.map((id) => ({ categoryId: id })) }
        : undefined,
    },
    include: { categories: { include: { category: true } } },
  });

  return NextResponse.json({ asset });
}
