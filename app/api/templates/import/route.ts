import { NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";
import { newStoragePath, saveFile } from "@/lib/storage";
import { extOf, templateMime, templateAssetKind } from "@/lib/templates";

// 把官方模板复制到用户资产库（引用到画布 = 生成一个节点）。
export async function POST(req: Request) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError("请求格式错误", 400);
  }
  const parsed = z.object({ path: z.string().min(1) }).safeParse(body);
  if (!parsed.success) return jsonError("参数错误", 400);

  const rel = parsed.data.path.replace(/\\/g, "/");
  if (rel.includes("..") || !rel.startsWith("templates/")) {
    return jsonError("非法路径", 400);
  }

  const abs = path.join(process.cwd(), "public", rel);
  const buf = await readFile(abs).catch(() => null);
  if (!buf) return jsonError("模板不存在", 404);

  const ext = extOf(rel);
  const kind = templateAssetKind(ext);
  if (!kind) return jsonError("不支持的模板类型", 400);

  const out = newStoragePath(user.id, ext);
  await saveFile(out, buf);
  const asset = await db.asset.create({
    data: {
      userId: user.id,
      name: rel.split("/").pop() ?? "template",
      mimeType: templateMime(ext),
      kind,
      ext,
      size: buf.length,
      path: out,
    },
  });

  return NextResponse.json({ asset });
}
