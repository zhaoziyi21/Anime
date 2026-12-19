import { readdir } from "node:fs/promises";
import path from "node:path";
import type { AssetKind } from "@prisma/client";
import { imageCategoryOf, type ImageTemplateCategory } from "./templateCategories";

export type TemplateKind = "image" | "video" | "audio";

export type TemplateEntry = {
  name: string;
  path: string; // 相对 public 的路径，如 templates/sfx/boom.mp3
  url: string; // 静态 URL
  kind: TemplateKind;
  // 图片分类（人物三视图/占位图/背景图/风格图/其他）；非图片为 null
  category: ImageTemplateCategory | null;
};

const EXT_KIND: Record<string, TemplateKind> = {
  jpg: "image",
  jpeg: "image",
  png: "image",
  webp: "image",
  gif: "image",
  mp4: "video",
  webm: "video",
  mp3: "audio",
  wav: "audio",
  ogg: "audio",
  m4a: "audio",
};

const EXT_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  mp4: "video/mp4",
  webm: "video/webm",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  m4a: "audio/mp4",
};

const EXT_ASSET_KIND: Record<string, AssetKind> = {
  jpg: "IMAGE",
  jpeg: "IMAGE",
  png: "IMAGE",
  webp: "IMAGE",
  gif: "IMAGE",
  mp4: "VIDEO",
  webm: "VIDEO",
  mp3: "AUDIO",
  wav: "AUDIO",
  ogg: "AUDIO",
  m4a: "AUDIO",
};

export function extOf(name: string): string {
  const i = name.lastIndexOf(".");
  return i >= 0 ? name.slice(i + 1).toLowerCase() : "";
}

export function templateKind(ext: string): TemplateKind | null {
  return EXT_KIND[ext] ?? null;
}

export function templateMime(ext: string): string {
  return EXT_MIME[ext] ?? "application/octet-stream";
}

export function templateAssetKind(ext: string): AssetKind | null {
  return EXT_ASSET_KIND[ext] ?? null;
}

async function walk(dir: string, base: string, out: TemplateEntry[]): Promise<void> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    const rel = path.join(base, e.name).replace(/\\/g, "/");
    if (e.isDirectory()) {
      await walk(full, rel, out);
    } else if (e.isFile()) {
      const kind = templateKind(extOf(e.name));
      if (kind) {
        const category = kind === "image" ? imageCategoryOf(rel) : null;
        out.push({ name: e.name, path: rel, url: `/${rel}`, kind, category });
      }
    }
  }
}

// 列出 public/templates 下的官方模板（图片/视频/音频，含 sfx 子目录）。
export async function listTemplates(): Promise<TemplateEntry[]> {
  const root = path.join(process.cwd(), "public", "templates");
  const out: TemplateEntry[] = [];
  await walk(root, "templates", out);
  return out;
}
