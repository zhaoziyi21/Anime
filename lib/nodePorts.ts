import type { NodeType } from "@/lib/nodeTypes";

// 连线的「带类型接口」定义。
// 每个节点一个输出口（主产物），多个带类型的输入口（目标 handle）。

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

// 各节点的输入口（按顺序渲染在节点左侧）
export const NODE_INPUTS: Record<NodeType, InputPort[]> = {
  TEXT: [{ id: "ref", label: "参考文本", accepts: ["text"] }],
  IMAGE: [
    { id: "prompt", label: "提示词", accepts: ["text"] },
    { id: "ref", label: "参考图", accepts: ["image"] },
  ],
  VIDEO: [
    { id: "prompt", label: "提示词", accepts: ["text"] },
    { id: "firstFrame", label: "首帧", accepts: ["image"] },
    { id: "lastFrame", label: "尾帧", accepts: ["image"] },
    { id: "ref", label: "参考图", accepts: ["image"] },
  ],
  AUDIO: [
    { id: "prompt", label: "朗读文本", accepts: ["text"] },
    { id: "voice", label: "参考音色", accepts: ["audio"] },
  ],
  SCRIPT: [{ id: "prompt", label: "梗概", accepts: ["text"] }],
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
export const PORT_COLORS: Record<PortKind, string> = {
  text: "#7E9CB8",
  image: "#A79DA9",
  video: "#D98B8B",
  audio: "#6FA287",
  shots: "#6E7F8F",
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
