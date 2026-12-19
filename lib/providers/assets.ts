import { readFile } from "node:fs/promises";
import { db } from "@/lib/db";
import { absPath } from "@/lib/storage";

// 本地资产文件 → base64 data URL（供需要把本地图片发给外部多模态接口的 provider 使用）。
export async function assetDataUrl(assetId: string): Promise<string> {
  const a = await db.asset.findUnique({ where: { id: assetId } });
  if (!a) throw new Error(`素材不存在：${assetId}`);
  const buf = await readFile(absPath(a.path));
  const mime = a.mimeType || "image/png";
  return `data:${mime};base64,${buf.toString("base64")}`;
}
