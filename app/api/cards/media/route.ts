import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";
import { detectFile, MAX_FILE_SIZE } from "@/lib/files";
import { newStoragePath, saveFile } from "@/lib/storage";

// 上传卡片专属媒体（参考图 / 音色录音），以 hidden 资产存储，不出现在散素材列表。
export async function POST(req: Request) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return jsonError("缺少文件", 400);

  const info = detectFile(file.name);
  if (!info) return jsonError("不支持的文件类型", 400);
  if (file.size > MAX_FILE_SIZE) return jsonError("文件超过 200MB", 400);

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
      hidden: true,
    },
  });

  return NextResponse.json({
    assetId: asset.id,
    name: asset.name,
    kind: asset.kind,
    mimeType: asset.mimeType,
  });
}
