import type { NodeType } from "@/lib/nodeTypes";

// 隐藏默认提示词（系统指令）：发送给模型、不在界面显示、不可编辑。
// 图片 / 视频 / 音频：作为前缀拼接到用户输入之前。
// 文本：按「文本生成模式」拼接（见 TEXT_MODE_PROMPTS）。
export const HIDDEN_DEFAULT_PROMPTS: Partial<Record<NodeType, string>> = {
  IMAGE: "生成图片：",
  VIDEO: "生成视频：",
  AUDIO: "生成音频：",
};

// 文本节点的生成模式（新增文本节点时选择）
export type TextMode = "txt2img" | "txt2video" | "txt2audio" | "free";

export const TEXT_MODES: { value: TextMode; label: string }[] = [
  { value: "txt2img", label: "文生图" },
  { value: "txt2video", label: "文生视频" },
  { value: "txt2audio", label: "文生音频" },
  { value: "free", label: "我自己写" },
];

export const TEXT_MODE_LABELS: Record<TextMode, string> = {
  txt2img: "文生图",
  txt2video: "文生视频",
  txt2audio: "文生音频",
  free: "我自己写",
};

// 文本节点各模式的隐藏默认提示词（发送给模型、不在界面显示、不可编辑）。
export const TEXT_MODE_PROMPTS: Record<TextMode, string> = {
  txt2img: "仅生成用户描述的图片提示词，不可添加额外信息",
  txt2video:
    "仅生成用户描述的视频脚本，不可添加额外信息，且必须按以下格式输出：时长：xx秒；比例：xx：xx；主体：xx；画面推进：xx；声音：xx；画面文字：xx。",
  txt2audio: "仅生成用户描述的音频提示词，不可添加额外信息",
  free: "",
};

// 取某节点的隐藏默认提示词（文本节点按已选模式）。
export function hiddenPromptFor(type: NodeType, textMode?: TextMode): string {
  if (type === "TEXT") return TEXT_MODE_PROMPTS[textMode ?? "free"] ?? "";
  return HIDDEN_DEFAULT_PROMPTS[type] ?? "";
}
