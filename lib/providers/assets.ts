import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { db } from "@/lib/db";
import { absPath } from "@/lib/storage";
import { runFfmpeg } from "@/lib/ffmpeg";

// 本地资产文件 → base64 data URL（供需要把本地图片发给外部多模态接口的 provider 使用）。
export async function assetDataUrl(assetId: string): Promise<string> {
  const a = await db.asset.findUnique({ where: { id: assetId } });
  if (!a) throw new Error(`素材不存在：${assetId}`);
  const buf = await readFile(absPath(a.path));
  const mime = a.mimeType || "image/png";
  return `data:${mime};base64,${buf.toString("base64")}`;
}

// Seedance 视频输入图片的宽高比约束（宽/高）
const VIDEO_ASPECT_MIN = 0.39;
const VIDEO_ASPECT_MAX = 2.5;

// 从图片文件头解析宽高（PNG/JPEG/GIF/BMP/WebP）；无法识别返回 null。
function imageSize(buf: Buffer): { width: number; height: number } | null {
  // PNG
  if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  // JPEG：扫描 SOFn 段
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = buf[i + 1];
      if (marker === 0xff) {
        i++;
        continue;
      }
      const len = buf.readUInt16BE(i + 2);
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof) return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
      i += 2 + len;
    }
    return null;
  }
  // GIF
  if (buf.length >= 10) {
    const sig = buf.toString("ascii", 0, 6);
    if (sig === "GIF87a" || sig === "GIF89a") {
      return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    }
  }
  // BMP
  if (buf.length >= 26 && buf[0] === 0x42 && buf[1] === 0x4d) {
    return { width: buf.readInt32LE(18), height: Math.abs(buf.readInt32LE(22)) };
  }
  // WebP
  if (buf.length >= 30 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
    const kind = buf.toString("ascii", 12, 16);
    if (kind === "VP8X") {
      // 扩展头：画布尺寸（24 位小端，值 +1）
      return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
    }
    if (kind === "VP8 ") {
      // 有损：关键帧头里的宽高（14 位）
      return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    }
    // VP8L（无损）位打包解析易错，跳过归一化，交由厂商报错
    return null;
  }
  return null;
}

// 把宽高比超出 Seedance 允许范围的图片「补黑边」到合法范围（不裁剪、不损失边缘内容）。
// 返回 null 表示无需处理或无法处理（原样透传）。
async function normalizeImageAspect(buf: Buffer): Promise<{ data: Buffer; mime: string } | null> {
  const size = imageSize(buf);
  if (!size || size.width <= 0 || size.height <= 0) return null;
  const aspect = size.width / size.height;
  if (aspect >= VIDEO_ASPECT_MIN && aspect <= VIDEO_ASPECT_MAX) return null;

  const even = (n: number) => n + (n % 2);
  let targetW: number;
  let targetH: number;
  if (aspect > VIDEO_ASPECT_MAX) {
    // 太宽：上下补黑边（+1 留余量，避免恰好在 2.5 边界被拒）
    // 两个维度都向上取偶：YUV420 输入要求偶数宽高，奇数宽会被 ffmpeg 向下取整导致放不下
    targetW = even(size.width);
    targetH = even(Math.ceil(size.width / VIDEO_ASPECT_MAX) + 1);
  } else {
    // 太窄（太竖）：左右补黑边
    targetW = even(Math.ceil(size.height * VIDEO_ASPECT_MIN) + 1);
    targetH = even(size.height);
  }
  const x = Math.floor((targetW - size.width) / 2);
  const y = Math.floor((targetH - size.height) / 2);

  const dir = await mkdtemp(path.join(tmpdir(), "anime-img-"));
  const inFile = path.join(dir, "in");
  const outFile = path.join(dir, "out.png");
  try {
    await writeFile(inFile, buf);
    await runFfmpeg([
      "-y",
      "-i", inFile,
      "-vf", `pad=${targetW}:${targetH}:${x}:${y}:color=black`,
      "-frames:v", "1",
      "-f", "image2",
      outFile,
    ]);
    const data = await readFile(outFile);
    return { data, mime: "image/png" };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// 本地资产 → data URL；宽高比超出 Seedance 允许范围时自动补黑边归一化（输出为 PNG）。
export async function assetDataUrlNormalized(assetId: string): Promise<string> {
  const a = await db.asset.findUnique({ where: { id: assetId } });
  if (!a) throw new Error(`素材不存在：${assetId}`);
  const buf = await readFile(absPath(a.path));
  const normalized = await normalizeImageAspect(buf);
  if (!normalized) {
    return `data:${a.mimeType || "image/png"};base64,${buf.toString("base64")}`;
  }
  return `data:${normalized.mime};base64,${normalized.data.toString("base64")}`;
}

// 本地参考图 → 外部 API 可下载的 data URL；data:/公网 URL 直传；/api/files/<id> 转 base64。
// 覆盖「一致性系统」产生的相对路径与「客户端 assetUrl」拼出的 localhost 绝对路径。
export async function resolveImageDataUrls(
  refImageIds: string[] | undefined,
  refImageUrls: string[] | undefined,
): Promise<string[]> {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (u: string) => {
    if (u && !seen.has(u)) {
      seen.add(u);
      out.push(u);
    }
  };

  if (refImageIds?.length) {
    for (const id of refImageIds) {
      try {
        push(await assetDataUrl(id));
      } catch {
        // 素材已删除则忽略
      }
    }
  }

  if (refImageUrls?.length) {
    for (const url of refImageUrls) {
      if (url.startsWith("data:")) {
        push(url);
        continue;
      }
      // 相对路径 /api/files/<id> 或本机绝对路径 http(s)://host/api/files/<id> 都能命中
      const m = url.match(/\/api\/files\/([A-Za-z0-9_-]+)/);
      if (m) {
        try {
          push(await assetDataUrl(m[1]));
        } catch {
          // 素材已删除则忽略
        }
        continue;
      }
      // 其余视为公网 URL，原样传递
      push(url);
    }
  }

  return out;
}

// 单个首/尾帧：本地资产（ID 或 /api/files/<id>）→ data URL；data:/公网 URL 直传；无输入返回 null。
export async function resolveImageUrl(
  id: string | undefined,
  url: string | undefined,
): Promise<string | null> {
  if (id) {
    try {
      return await assetDataUrlNormalized(id);
    } catch {
      // 素材已删除，继续尝试按 url 解析
    }
  }
  if (!url) return null;
  if (url.startsWith("data:")) return url;
  const m = url.match(/\/api\/files\/([A-Za-z0-9_-]+)/);
  if (m) {
    try {
      return await assetDataUrlNormalized(m[1]);
    } catch {
      return null;
    }
  }
  return url;
}
