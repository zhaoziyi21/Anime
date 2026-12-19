"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import type { NodeProps } from "@xyflow/react";
import { Handle, Position } from "@xyflow/react";
import {
  FileText,
  Image as ImageIcon,
  Video,
  AudioLines,
  Scissors,
  ScrollText,
  Maximize2,
  Plus,
  type LucideIcon,
} from "lucide-react";
import { NODE_TYPE_LABELS, type NodeType } from "@/lib/nodeTypes";
import { NODE_INPUTS, NODE_OUTPUT, PORT_COLORS, OUTPUT_PORT_ID, UNIFIED_INPUT_PORT } from "@/lib/nodePorts";
import { TEXT_MODE_LABELS } from "@/lib/nodeDefaults";
import type { CanvasNodeData } from "@/lib/canvasTypes";
import { MediaLightbox, type MediaPreviewItem } from "@/components/MediaLightbox";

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
  const inputs = NODE_INPUTS[type];
  const [preview, setPreview] = useState<MediaPreviewItem | null>(null);

  // 生成进度（画布级轮询写回 node.data，面板关闭后节点卡片仍可持续展示）
  const activeJobId = typeof d.activeJobId === "string" ? d.activeJobId : "";
  const activeJobProgress = typeof d.activeJobProgress === "number" ? d.activeJobProgress : null;
  const activeJobStatus = typeof d.activeJobStatus === "string" ? d.activeJobStatus : "";
  const generating = activeJobId.length > 0 && activeJobProgress !== null;

  // 保存到资产（需求 4）：文本/图片/视频/音频常驻按钮，空节点置灰。
  const saveable = type === "TEXT" || type === "IMAGE" || type === "VIDEO" || type === "AUDIO";
  const currentAssetId = (d.resultAssetId as string) || (d.assetId as string) || undefined;
  const hasResult = type === "TEXT" ? typeof d.resultText === "string" && d.resultText.length > 0 : !!currentAssetId;
  // 视频节点当前模式（供节点卡片展示）
  const videoMode =
    type === "VIDEO"
      ? (() => {
          const p = (d.prompt as string) ?? "";
          const hasFirst = /首帧[：:]\s*@/.test(p);
          const hasLast = /尾帧[：:]\s*@/.test(p);
          if (hasFirst || hasLast) return hasLast ? "首尾帧" : "首帧";
          const refs = (d.refs as { kind?: string }[] | undefined) ?? [];
          if (refs.some((r) => ["IMAGE", "VIDEO", "AUDIO"].includes(String(r.kind)))) return "全模态参考";
          return "文生视频";
        })()
      : null;
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [saveErr, setSaveErr] = useState("");

  async function saveToAssets() {
    if (!hasResult || saveState === "saving" || saveState === "saved") return;
    setSaveState("saving");
    setSaveErr("");
    try {
      if (type === "TEXT") {
        const res = await fetch("/api/assets/text", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: (d.label as string) || "文本", content: d.resultText as string }),
        });
        const dd = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(dd.error || "保存失败");
      } else {
        const res = await fetch(`/api/assets/${currentAssetId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ hidden: false }),
        });
        const dd = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(dd.error || "保存失败");
      }
      setSaveState("saved");
    } catch (e) {
      setSaveErr(e instanceof Error ? e.message : "保存失败");
      setSaveState("idle");
    }
  }

  function openPreview(kind: MediaPreviewItem["kind"]) {
    setPreview({ kind, assetId: previewId ?? undefined, title: String(d.label ?? "") });
  }

  return (
    <div
      className={`relative min-w-[168px] max-w-[220px] rounded-xl border bg-white p-3 pl-6 shadow-soft transition ${
        inputs.length > 1 ? "min-h-[170px]" : ""
      } ${selected ? "border-brand ring-2 ring-brand/20" : "border-ink-200"}`}
    >
      {inputs.map((port, i) => (
        <Handle
          key={port.id}
          id={port.id}
          type="target"
          position={Position.Left}
          style={{
            top: `${((i + 1) / (inputs.length + 1)) * 100}%`,
            background: port.id === UNIFIED_INPUT_PORT ? PORT_COLORS.input : PORT_COLORS[port.accepts[0]],
          }}
          className="anime-port !flex !h-6 !w-6 items-center justify-center !border-2 !border-white !p-0 !text-white"
          title={`${port.label}（接受 ${port.accepts.join("/")}）`}
        >
          <Plus className="pointer-events-none h-3 w-3" strokeWidth={3} />
        </Handle>
      ))}
      {inputs.length > 1 &&
        inputs.map((port, i) => (
          <span
            key={`label-${port.id}`}
            className="pointer-events-none absolute left-5 text-[9px] leading-none text-ink-400"
            style={{
              top: `${((i + 1) / (inputs.length + 1)) * 100}%`,
              transform: "translateY(-50%)",
            }}
          >
            {port.label}
          </span>
        ))}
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
          <div className="text-[10px] text-ink-400">
            {type === "TEXT" && TEXT_MODE_LABELS[d.textMode as keyof typeof TEXT_MODE_LABELS]
              ? `${NODE_TYPE_LABELS[type]} · ${TEXT_MODE_LABELS[d.textMode as keyof typeof TEXT_MODE_LABELS]}`
              : NODE_TYPE_LABELS[type]}
            {videoMode ? ` · ${videoMode}` : ""}
          </div>
        </div>
      </div>

      {previewId && type === "IMAGE" && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            openPreview("IMAGE");
          }}
          className="group/media relative mt-2 block w-full overflow-hidden rounded-lg"
          title="点击查看大图"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`/api/files/${previewId}`}
            alt={d.label}
            className="h-24 w-full rounded-lg object-cover"
          />
          <span className="absolute right-1.5 top-1.5 flex items-center gap-1 rounded bg-black/50 px-1.5 py-1 text-[10px] text-white opacity-0 transition group-hover/media:opacity-100">
            <Maximize2 className="h-3 w-3" />
            查看
          </span>
        </button>
      )}

      {previewId && type === "VIDEO" && (
        <div className="group/media relative mt-2">
          {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
          <video
            src={`/api/files/${previewId}`}
            controls
            className="h-24 w-full rounded-lg object-cover"
          />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openPreview("VIDEO");
            }}
            className="absolute right-1.5 top-1.5 flex items-center gap-1 rounded bg-black/50 px-1.5 py-1 text-[10px] text-white opacity-0 transition group-hover/media:opacity-100"
            title="全屏播放"
          >
            <Maximize2 className="h-3 w-3" />
            查看
          </button>
        </div>
      )}

      {previewId && type === "AUDIO" && (
        <div className="mt-2 flex items-center gap-1.5">
          {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
          <audio src={`/api/files/${previewId}`} controls className="w-full min-w-0" />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openPreview("AUDIO");
            }}
            className="shrink-0 rounded p-1 text-ink-400 transition hover:bg-ink-50 hover:text-brand"
            title="放大查看"
          >
            <Maximize2 className="h-4 w-4" />
          </button>
        </div>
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

      {saveable && (
        <div className="mt-2 flex items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void saveToAssets();
            }}
            disabled={!hasResult || saveState === "saving" || saveState === "saved"}
            className={`nodrag flex-1 rounded-md border px-2 py-1 text-[10px] transition ${
              saveState === "saved"
                ? "border-emerald-200 bg-emerald-50 text-emerald-600"
                : hasResult
                  ? "border-ink-200 text-ink-600 hover:border-brand hover:text-brand"
                  : "cursor-not-allowed border-ink-100 bg-ink-50 text-ink-300"
            }`}
            title={saveState === "saved" ? "已保存到资产库" : "保存到资产库"}
          >
            {saveState === "saving" ? "保存中…" : saveState === "saved" ? "已保存" : "保存到资产"}
          </button>
        </div>
      )}
      {saveErr && <div className="mt-1 text-[9px] text-red-500">{saveErr}</div>}

      {generating && (
        <div className="mt-2">
          <div className="mb-1 flex items-center justify-between text-[9px] text-ink-400">
            <span>{activeJobStatus === "QUEUED" ? "排队中…" : `生成中 ${activeJobProgress}%`}</span>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-ink-100">
            {activeJobStatus === "QUEUED" ? (
              <div className="h-full w-1/3 animate-pulse rounded-full bg-brand" />
            ) : (
              <div
                className="h-full bg-brand transition-all duration-300"
                style={{ width: `${activeJobProgress}%` }}
              />
            )}
          </div>
        </div>
      )}

      <Handle
        id={OUTPUT_PORT_ID}
        type="source"
        position={Position.Right}
        style={{ background: PORT_COLORS[NODE_OUTPUT[type]] }}
        className="anime-port !flex !h-6 !w-6 items-center justify-center !border-2 !border-white !p-0 !text-white"
        title={`输出：${NODE_OUTPUT[type]}`}
      >
        <Plus className="pointer-events-none h-3 w-3" strokeWidth={3} />
      </Handle>

      {preview &&
        typeof document !== "undefined" &&
        createPortal(
          <MediaLightbox item={preview} onClose={() => setPreview(null)} />,
          document.body,
        )}
    </div>
  );
}
