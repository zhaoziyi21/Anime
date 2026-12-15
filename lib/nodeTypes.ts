export const NODE_TYPES = [
  "TEXT",
  "IMAGE",
  "VIDEO",
  "AUDIO",
  "EDITOR",
  "SCRIPT",
] as const;

export type NodeType = (typeof NODE_TYPES)[number];

export const NODE_TYPE_LABELS: Record<NodeType, string> = {
  TEXT: "文本",
  IMAGE: "图片",
  VIDEO: "视频",
  AUDIO: "音频",
  EDITOR: "剪辑器",
  SCRIPT: "脚本",
};
