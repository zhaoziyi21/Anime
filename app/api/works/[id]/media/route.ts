import { readFile } from "node:fs/promises";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { jsonError } from "@/lib/api";
import { absPath } from "@/lib/storage";

// 作品媒体服务：公开作品（或作者本人）可访问封面 / 成片 mp4。
// 支持 Range（视频播放/拖拽必需）；?download=1 时以附件下载。
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const url = new URL(req.url);
  const field = url.searchParams.get("field") === "cover" ? "cover" : "mp4";
  const download = url.searchParams.get("download") === "1";

  const work = await db.work.findFirst({ where: { id } });
  if (!work) return jsonError("作品不存在", 404);

  const session = await getSession();
  const isOwner = !!session && session.userId === work.userId;
  const isPublic = work.isPublic && work.status === "published";
  if (!isOwner && !isPublic) return jsonError("作品不存在", 404);

  const assetId = field === "cover" ? work.coverAssetId : work.mp4AssetId;
  if (!assetId) return jsonError("无此媒体", 404);

  const asset = await db.asset.findUnique({
    where: { id: assetId },
    select: { mimeType: true, path: true, name: true },
  });
  if (!asset) return jsonError("文件缺失", 404);

  const data = await readFile(absPath(asset.path)).catch(() => null);
  if (!data) return jsonError("文件缺失", 404);

  const baseHeaders: Record<string, string> = {
    "Content-Type": asset.mimeType,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=3600",
  };
  if (download) {
    const filename = encodeURIComponent(asset.name);
    baseHeaders["Content-Disposition"] = `attachment; filename*=UTF-8''${filename}`;
  }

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
