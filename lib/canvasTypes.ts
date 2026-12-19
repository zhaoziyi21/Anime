import type { NodeType } from "@/lib/nodeTypes";
import type { Node, Edge } from "@xyflow/react";

export type CanvasNodeData = {
  type: NodeType;
  label: string;
  prompt?: string;
  resultText?: string;
  assetId?: string;
  resultAssetId?: string;
  cardId?: string;
  results?: NodeResult[];
  activeJobId?: string;
  activeJobProgress?: number | null;
  activeJobStatus?: string;
  [key: string]: unknown;
};

// 生成结果版本（一条历史记录）
export type NodeResult = {
  id: string;
  assetId?: string;
  text?: string;
  createdAt: number;
};

export type CanvasRFNode = Node<CanvasNodeData>;

export type CanvasEdgeData = {
  sourcePort?: string; // 输出口（恒为 "output"）
  targetPort?: string; // 目标输入口 id
};
export type CanvasRFEdge = Edge<CanvasEdgeData>;
