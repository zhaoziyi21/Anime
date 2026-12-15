import { readFile } from "node:fs/promises";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";
import { absPath } from "@/lib/storage";

// 鉴权文件服务：图片/视频/音频/文本均通过此路由访问，保护私有资产。
export async function GET(
  req: Request,
  { params }: { params: Promise<{ assetId: string }> },
) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const { assetId } = await params;
  const asset = await db.asset.findFirst({
    where: { id: assetId, userId: user.id },
    select: { id: true, mimeType: true, path: true },
  });
  if (!asset) return jsonError("资产不存在", 404);

  const data = await readFile(absPath(asset.path)).catch(() => null);
  if (!data) return jsonError("文件缺失", 404);

  const baseHeaders: Record<string, string> = {
    "Content-Type": asset.mimeType,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=31536000, immutable",
  };

  // 支持 Range 请求（视频播放/拖拽必需）
  const range = req.headers.get("range");
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (m) {
      const start = m[1] ? parseInt(m[1], 10) : 0;
      const end = m[2] ? parseInt(m[2], 10) : data.length - 1;
      const safeStart = Math.max(0, Math.min(start, data.length - 1));
      const safeEnd = Math.max(safeStart, Math.min(end, data.length - 1));
      const chunk = data.subarray(safeStart, safeEnd + 1);
      return new Response(new Uint8Array(chunk), {
        status: 206,
        headers: {
          ...baseHeaders,
          "Content-Range": `bytes ${safeStart}-${safeEnd}/${data.length}`,
          "Content-Length": String(chunk.length),
        },
      });
    }
  }

  return new Response(new Uint8Array(data), {
    headers: { ...baseHeaders, "Content-Length": String(data.length) },
  });
}
