import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";
import { newStoragePath, saveFile } from "@/lib/storage";

// 把文本节点的生成结果保存为 .txt 资产（需求 4）。
export async function POST(req: Request) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError("请求格式错误", 400);
  }
  const { name, content } = (body ?? {}) as { name?: string; content?: string };
  if (typeof content !== "string" || !content.trim()) {
    return jsonError("内容为空", 400);
  }

  const trimmedName = (
    typeof name === "string" && name.trim() ? name.trim() : "文本"
  ).slice(0, 255);

  const buffer = Buffer.from(content, "utf8");
  const relPath = newStoragePath(user.id, "txt");
  await saveFile(relPath, buffer);

  const asset = await db.asset.create({
    data: {
      userId: user.id,
      name: trimmedName,
      mimeType: "text/plain",
      kind: "TEXT",
      ext: "txt",
      size: buffer.length,
      path: relPath,
      hidden: false,
    },
  });

  return NextResponse.json({ asset });
}
