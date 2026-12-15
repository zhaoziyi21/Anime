import type { AssetKind } from "@prisma/client";

export const MAX_FILE_SIZE = 200 * 1024 * 1024; // 200 MB

type FileInfo = { ext: string; kind: AssetKind; mime: string } | null;

const EXT_MAP: Record<string, { kind: AssetKind; mime: string }> = {
  jpg: { kind: "IMAGE", mime: "image/jpeg" },
  jpeg: { kind: "IMAGE", mime: "image/jpeg" },
  png: { kind: "IMAGE", mime: "image/png" },
  webp: { kind: "IMAGE", mime: "image/webp" },
  mp4: { kind: "VIDEO", mime: "video/mp4" },
  mp3: { kind: "AUDIO", mime: "audio/mpeg" },
  txt: { kind: "TEXT", mime: "text/plain" },
  srt: { kind: "TEXT", mime: "application/x-subrip" },
};

export function extOf(name: string): string {
  const i = name.lastIndexOf(".");
  return i >= 0 ? name.slice(i + 1).toLowerCase() : "";
}

export function detectFile(name: string): FileInfo {
  const ext = extOf(name);
  const hit = EXT_MAP[ext];
  return hit ? { ext, kind: hit.kind, mime: hit.mime } : null;
}

export function isAllowedExt(name: string): boolean {
  return extOf(name) in EXT_MAP;
}
