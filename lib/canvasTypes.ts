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
  [key: string]: unknown;
};

export type CanvasRFNode = Node<CanvasNodeData>;
export type CanvasRFEdge = Edge;
