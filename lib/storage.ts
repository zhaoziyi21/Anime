import { mkdir, writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

// 生成产物与上传资产统一放在项目根 storage/ 下（相对路径入库，可移植）。
export function newStoragePath(userId: string, ext: string): string {
  return path.join("storage", userId, `${randomUUID()}.${ext}`);
}

export function absPath(relPath: string): string {
  return path.join(process.cwd(), relPath);
}

export async function saveFile(relPath: string, buffer: Buffer): Promise<void> {
  const abs = absPath(relPath);
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, buffer);
}

export async function deleteFile(relPath: string): Promise<void> {
  await unlink(absPath(relPath)).catch(() => {});
}
