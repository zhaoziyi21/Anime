import { mkdir, readdir, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { absPath, saveFile } from "@/lib/storage";

// 商家收款码：支付宝 / 微信各一张，放在 storage/pay/{method}.{ext}。
// 同一方式只保留一张图，重新上传即替换。
export const PAY_METHODS = ["alipay", "wechat"] as const;
export type PayMethod = (typeof PAY_METHODS)[number];

const PAY_DIR = "storage/pay";
const IMAGE_EXTS = ["png", "jpg", "jpeg", "webp"] as const;

export const PAY_QR_MAX_BYTES = 5 * 1024 * 1024; // 5 MB

const MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

export function isPayMethod(value: string): value is PayMethod {
  return (PAY_METHODS as readonly string[]).includes(value);
}

export function payQrExtAllowed(ext: string): boolean {
  return (IMAGE_EXTS as readonly string[]).includes(ext);
}

export function payQrMime(ext: string): string {
  return MIME[ext] ?? "application/octet-stream";
}

// 简单文件头校验，避免把非图片改名成 .png 上传。
export function payQrLooksValid(ext: string, buf: Buffer): boolean {
  if (buf.length < 12) return false;
  switch (ext) {
    case "png":
      return buf
        .subarray(0, 8)
        .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    case "jpg":
    case "jpeg":
      return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    case "webp":
      return (
        buf.subarray(0, 4).toString("ascii") === "RIFF" &&
        buf.subarray(8, 12).toString("ascii") === "WEBP"
      );
    default:
      return false;
  }
}

export type PayQrFile = {
  method: PayMethod;
  relPath: string;
  ext: string;
  mime: string;
  size: number;
  updatedAt: string;
};

function extOfName(name: string): string {
  const i = name.lastIndexOf(".");
  return i >= 0 ? name.slice(i + 1).toLowerCase() : "";
}

async function listPayDir(): Promise<string[]> {
  try {
    return await readdir(absPath(PAY_DIR));
  } catch {
    return [];
  }
}

export async function findPayQr(method: PayMethod): Promise<PayQrFile | null> {
  const names = await listPayDir();
  const candidates = names
    .filter((n) => extOfName(n) && n === `${method}.${extOfName(n)}`)
    .filter((n) => payQrExtAllowed(extOfName(n)));
  if (!candidates.length) return null;

  const name = candidates[0];
  const ext = extOfName(name);
  const relPath = path.join(PAY_DIR, name);
  try {
    const info = await stat(absPath(relPath));
    return {
      method,
      relPath,
      ext,
      mime: payQrMime(ext),
      size: info.size,
      updatedAt: info.mtime.toISOString(),
    };
  } catch {
    return null;
  }
}

export async function listPayQrs(): Promise<Record<PayMethod, PayQrFile | null>> {
  const entries = await Promise.all(
    PAY_METHODS.map(async (m) => [m, await findPayQr(m)] as const),
  );
  return Object.fromEntries(entries) as Record<PayMethod, PayQrFile | null>;
}

export type PayQrInfo = { url: string; updatedAt: string };

// 前端可直接使用的状态：url 指向图片路由，并带 mtime 作缓存击穿参数。
export async function payQrState(): Promise<Record<PayMethod, PayQrInfo | null>> {
  const qrs = await listPayQrs();
  const toInfo = (m: PayMethod, f: PayQrFile | null): PayQrInfo | null =>
    f
      ? {
          url: `/api/pay-qr/${m}?v=${Date.parse(f.updatedAt) || 0}`,
          updatedAt: f.updatedAt,
        }
      : null;
  return { alipay: toInfo("alipay", qrs.alipay), wechat: toInfo("wechat", qrs.wechat) };
}

export async function savePayQr(
  method: PayMethod,
  buffer: Buffer,
  ext: string,
): Promise<PayQrFile> {
  if (!payQrExtAllowed(ext)) throw new Error("不支持的图片格式");
  await mkdir(absPath(PAY_DIR), { recursive: true });
  await removePayQr(method);
  const relPath = path.join(PAY_DIR, `${method}.${ext}`);
  await saveFile(relPath, buffer);
  const saved = await findPayQr(method);
  if (!saved) throw new Error("收款码写入失败");
  return saved;
}

export async function removePayQr(method: PayMethod): Promise<void> {
  const names = await listPayDir();
  await Promise.all(
    names
      .filter((n) => extOfName(n) && n === `${method}.${extOfName(n)}`)
      .map((n) => unlink(absPath(path.join(PAY_DIR, n))).catch(() => {})),
  );
}
