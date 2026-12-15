import { readFile } from "node:fs/promises";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";
import { absPath } from "@/lib/storage";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const { id } = await params;
  const asset = await db.asset.findFirst({
    where: { id, userId: user.id },
    select: { id: true, name: true, mimeType: true, path: true },
  });
  if (!asset) return jsonError("资产不存在", 404);

  const data = await readFile(absPath(asset.path)).catch(() => null);
  if (!data) return jsonError("文件缺失", 404);

  const filename = encodeURIComponent(asset.name);
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": asset.mimeType,
      "Content-Disposition": `attachment; filename*=UTF-8''${filename}`,
      "Content-Length": String(data.length),
    },
  });
}
