import type { NodeType } from "@/lib/nodeTypes";

// 连线的「带类型接口」定义。
// 每个节点一个输出口（主产物）；除编辑器外，每个节点一个统一输入口（accepts 列出可接受的来源类型）。

export type PortKind = "text" | "image" | "video" | "audio" | "shots";

// 各节点的输出产物类型
export const NODE_OUTPUT: Record<NodeType, PortKind> = {
  TEXT: "text",
  IMAGE: "image",
  VIDEO: "video",
  AUDIO: "audio",
  SCRIPT: "shots",
  EDITOR: "video", // 成片
};

export type InputPort = {
  id: string; // handle id，也作为连线 data.targetPort
  label: string;
  accepts: PortKind[]; // 接受的上游产物类型
};

// 统一输入口 id（除编辑器外所有节点共用一个输入口）
export const UNIFIED_INPUT_PORT = "input";

// 各节点的输入口（按顺序渲染在节点左侧）
export const NODE_INPUTS: Record<NodeType, InputPort[]> = {
  TEXT: [{ id: UNIFIED_INPUT_PORT, label: "输入", accepts: ["text", "image"] }],
  IMAGE: [{ id: UNIFIED_INPUT_PORT, label: "输入", accepts: ["text", "image"] }],
  VIDEO: [{ id: UNIFIED_INPUT_PORT, label: "输入", accepts: ["text", "image", "video", "audio"] }],
  AUDIO: [{ id: UNIFIED_INPUT_PORT, label: "输入", accepts: ["text", "audio"] }],
  SCRIPT: [{ id: UNIFIED_INPUT_PORT, label: "输入", accepts: ["text"] }],
  EDITOR: [
    { id: "video", label: "视频片段", accepts: ["video", "image"] },
    { id: "voice", label: "对白", accepts: ["audio"] },
    { id: "sfx", label: "音效", accepts: ["audio"] },
    { id: "bgm", label: "BGM", accepts: ["audio"] },
    { id: "shots", label: "分镜", accepts: ["shots"] },
  ],
};

export const OUTPUT_PORT_ID = "output";

// 端口颜色（按产物类型，用于 handle 与连线）
export const PORT_COLORS: Record<PortKind | "input", string> = {
  text: "#7E9CB8",
  image: "#A79DA9",
  video: "#D98B8B",
  audio: "#6FA287",
  shots: "#6E7F8F",
  input: "#8F8578", // 统一输入口（中性色）
};

// 判断「源节点 → 目标节点的某输入口」是否可连
export function isConnectable(sourceType: NodeType, targetType: NodeType, targetPort: string): boolean {
  const out = NODE_OUTPUT[sourceType];
  const port = NODE_INPUTS[targetType]?.find((p) => p.id === targetPort);
  return !!port && port.accepts.includes(out);
}

// 源节点 → 目标节点的默认输入口（第一个接受源产物类型的口）；用于 @ 引用自动连线
export function defaultTargetPort(sourceType: NodeType, targetType: NodeType): string | undefined {
  const out = NODE_OUTPUT[sourceType];
  return NODE_INPUTS[targetType]?.find((p) => p.accepts.includes(out))?.id;
}
