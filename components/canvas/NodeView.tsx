"use client";

import type { NodeProps } from "@xyflow/react";
import { Handle, Position } from "@xyflow/react";
import {
  FileText,
  Image as ImageIcon,
  Video,
  AudioLines,
  Scissors,
  ScrollText,
  type LucideIcon,
} from "lucide-react";
import { NODE_TYPE_LABELS, type NodeType } from "@/lib/nodeTypes";
import type { CanvasNodeData } from "@/lib/canvasTypes";

const ICONS: Record<NodeType, LucideIcon> = {
  TEXT: FileText,
  IMAGE: ImageIcon,
  VIDEO: Video,
  AUDIO: AudioLines,
  EDITOR: Scissors,
  SCRIPT: ScrollText,
};

const TINTS: Record<NodeType, string> = {
  TEXT: "text-sky-600 bg-sky-50",
  IMAGE: "text-violet-600 bg-violet-50",
  VIDEO: "text-rose-600 bg-rose-50",
  AUDIO: "text-emerald-600 bg-emerald-50",
  EDITOR: "text-amber-600 bg-amber-50",
  SCRIPT: "text-brand-600 bg-brand-50",
};

export function NodeView({ data, selected }: NodeProps) {
  const d = data as unknown as CanvasNodeData;
  const type: NodeType = d.type ?? "TEXT";
  const Icon = ICONS[type];
  const previewId = d.resultAssetId || d.assetId;

  return (
    <div
      className={`min-w-[168px] max-w-[220px] rounded-xl border bg-white p-3 shadow-soft transition ${
        selected ? "border-brand ring-2 ring-brand/20" : "border-ink-200"
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2.5 !w-2.5 !border-2 !border-white !bg-ink-400"
      />
      <div className="flex items-center gap-2">
        <span
          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${TINTS[type]}`}
        >
          <Icon className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0">
          <div className="truncate text-sm font-medium text-ink-800">
            {d.label || NODE_TYPE_LABELS[type]}
          </div>
          <div className="text-[10px] text-ink-400">{NODE_TYPE_LABELS[type]}</div>
        </div>
      </div>

      {previewId && type === "IMAGE" && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`/api/files/${previewId}`}
          alt={d.label}
          className="mt-2 h-24 w-full rounded-lg object-cover"
        />
      )}

      {previewId && type === "VIDEO" && (
        // eslint-disable-next-line jsx-a11y/media-has-caption
        <video
          src={`/api/files/${previewId}`}
          controls
          className="mt-2 h-24 w-full rounded-lg object-cover"
        />
      )}

      {previewId && type === "AUDIO" && (
        // eslint-disable-next-line jsx-a11y/media-has-caption
        <audio src={`/api/files/${previewId}`} controls className="mt-2 w-full" />
      )}

      {d.prompt && type !== "IMAGE" && (
        <p className="mt-2 line-clamp-2 text-xs text-ink-500">{d.prompt}</p>
      )}

      {d.resultText && type === "TEXT" && (
        <div className="mt-2 rounded-lg border border-sky-100 bg-sky-50 px-2 py-1.5">
          <div className="mb-0.5 text-[10px] font-medium text-sky-600">生成结果</div>
          <p className="line-clamp-4 whitespace-pre-wrap break-words text-xs leading-relaxed text-ink-700">
            {d.resultText}
          </p>
        </div>
      )}

      <Handle
        type="source"
        position={Position.Right}
        className="!h-2.5 !w-2.5 !border-2 !border-white !bg-ink-400"
      />
    </div>
  );
}
