// 客户端节点生成编排：构建 payload、提交轮询、产物解析、上游拓扑排序。
// 供 NodeEditorPanel 复用（目标节点 + 自动拓扑上游节点）。
import type { CanvasRFNode, CanvasRFEdge } from "./canvasTypes";
import type { NodeType } from "./nodeTypes";
import { hiddenPromptFor, type TextMode } from "./nodeDefaults";
import { imageQualityPrefix, renderFormatSuffix, cleanFormatConflicts, type ImageQuality } from "./promptFormat";

export const IMG_DIMS: Record<string, { width: number; height: number }> = {
  "1:1": { width: 1024, height: 1024 },
  "16:9": { width: 1280, height: 720 },
  "9:16": { width: 720, height: 1280 },
  "4:3": { width: 1024, height: 768 },
  "3:4": { width: 768, height: 1024 },
};

export const VIDEO_DIMS: Record<string, { width: number; height: number }> = {
  "16:9": { width: 1280, height: 720 },
  "9:16": { width: 720, height: 1280 },
  "1:1": { width: 720, height: 720 },
};

export async function pollJob(jobId: string) {
  for (;;) {
    const res = await fetch(`/api/jobs/${jobId}`);
    const d = await res.json();
    const job = d.job;
    if (!job) throw new Error("任务不存在");
    if (job.status === "SUCCESS") return job;
    if (job.status === "FAILED" || job.status === "CANCELLED") {
      throw new Error(job.error || "生成失败");
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

function assetUrl(assetId: string): string {
  if (typeof window === "undefined") return `/api/files/${assetId}`;
  return `${window.location.origin}/api/files/${assetId}`;
}

// 可被 NodeEditorPanel / 自动拓扑生成的节点类型
const GENERATABLE = new Set<NodeType>(["TEXT", "IMAGE", "VIDEO", "AUDIO"]);

// 从 node.data 读取选项并构建 payload（含格式注入与冲突清洗）
export function buildNodePayload(node: CanvasRFNode): {
  type: NodeType;
  modelId: string;
  payload: Record<string, unknown>;
  bindings?: Record<string, unknown>;
  references?: { id: string; kind: string }[];
} {
  const d = node.data;
  const type = d.type;
  const modelId = (d.modelId as string) ?? "";
  const rawPrompt = (d.prompt as string) ?? "";

  const imgRatio = (d.imgRatio as string) ?? "1:1";
  const imgCount = (d.imgCount as number) ?? 1;
  const imgQuality = (d.imgQuality as ImageQuality) ?? "standard";
  const videoRatio = (d.videoRatio as string) ?? "16:9";
  const videoRes = (d.videoRes as string) ?? "720p";
  const videoDur = (d.videoDur as number) ?? 5;
  const videoCamera = (d.videoCamera as string) ?? "";
  const audioMode = (d.audioMode as string) ?? "tts";
  const audioLang = (d.audioLang as string) ?? "中文";
  const audioRate = (d.audioRate as number) ?? 16000;
  const audioFormat = (d.audioFormat as string) ?? "mp3";
  const firstFrameId = (d.firstFrameId as string) ?? "";
  const lastFrameId = (d.lastFrameId as string) ?? "";

  // 隐藏默认提示词（系统指令）：图片/视频/音频作前缀，文本按模式拼接。
  const hidden = hiddenPromptFor(type, (d.textMode as TextMode) || undefined);

  let payload: Record<string, unknown>;
  if (type === "TEXT") {
    const prompt = hidden ? hidden + (rawPrompt ? `\n\n${rawPrompt}` : "") : rawPrompt;
    payload = { prompt, maxTokens: 1024 };
  } else if (type === "IMAGE") {
    const o = { ratio: imgRatio, imageQuality: imgQuality };
    const r = cleanFormatConflicts(rawPrompt, type, o);
    const prompt = hidden + imageQualityPrefix(imgQuality) + r.prompt + renderFormatSuffix(type, o);
    const dim = IMG_DIMS[imgRatio] ?? IMG_DIMS["1:1"];
    payload = { prompt, count: imgCount, width: dim.width, height: dim.height };
  } else if (type === "VIDEO") {
    const o = { ratio: videoRatio, seconds: videoDur, resolution: videoRes, camera: videoCamera || undefined };
    const r = cleanFormatConflicts(rawPrompt, type, o);
    const prompt = hidden + r.prompt + renderFormatSuffix(type, o);
    const dim = VIDEO_DIMS[videoRatio] ?? VIDEO_DIMS["16:9"];
    payload = {
      prompt,
      seconds: videoDur,
      ratio: videoRatio,
      resolution: videoRes,
      camera: videoCamera || undefined,
      width: dim.width,
      height: dim.height,
      ...(firstFrameId ? { firstFrameUrl: assetUrl(firstFrameId) } : {}),
      ...(lastFrameId ? { lastFrameUrl: assetUrl(lastFrameId) } : {}),
    };
  } else {
    payload = {
      prompt: hidden + rawPrompt, // 描述（拼默认词）
      text: rawPrompt, // TTS 待朗读文本（不拼默认词，避免被读出来）
      mode: audioMode,
      language: audioLang,
      sampleRate: audioRate,
      format: audioFormat,
    };
  }

  const bindings = d.bindings as Record<string, unknown> | undefined;
  const references = (d.refs as { id: string; type: string }[] | undefined)?.map((r) => ({ id: r.id, kind: r.type }));

  return { type, modelId, payload, bindings, references };
}

// 提交 + 轮询，返回产物
export async function runNodeGeneration(node: CanvasRFNode): Promise<{ assetId?: string; text?: string }> {
  if (!GENERATABLE.has(node.data.type)) throw new Error("该节点类型不支持自动生成");
  const { type, modelId, payload, bindings, references } = buildNodePayload(node);
  if (!modelId) throw new Error("节点未选择模型");
  const res = await fetch("/api/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      type,
      modelId,
      payload,
      ...(bindings ? { bindings } : {}),
      ...(references && references.length ? { references } : {}),
    }),
  });
  const dd = await res.json();
  if (!res.ok) throw new Error(dd.error || "提交失败");
  const job = await pollJob(dd.job.id);
  return { assetId: job.result?.assetId, text: job.result?.text };
}

// 节点当前可用产物
export type NodeProduct = { kind: string; text?: string; assetId?: string };

export function resolveNodeProduct(node: CanvasRFNode): NodeProduct {
  const d = node.data;
  if (d.type === "TEXT") {
    return { kind: "text", text: (d.resultText as string) || (d.prompt as string) || "" };
  }
  const kindMap: Record<string, string> = { IMAGE: "image", VIDEO: "video", AUDIO: "audio", SCRIPT: "shots", EDITOR: "video" };
  return {
    kind: kindMap[d.type] ?? "image",
    assetId: (d.resultAssetId as string) || (d.assetId as string) || undefined,
  };
}

// 上游节点（按拓扑序，不含目标本身）；成环抛错
export function upstreamOrder(targetId: string, nodes: CanvasRFNode[], edges: CanvasRFEdge[]): CanvasRFNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const incoming = new Map<string, string[]>();
  for (const e of edges) {
    const list = incoming.get(e.target) ?? [];
    list.push(e.source);
    incoming.set(e.target, list);
  }
  const order: CanvasRFNode[] = [];
  const visited = new Set<string>();
  const visiting = new Set<string>();
  function visit(id: string) {
    if (visited.has(id)) return;
    if (visiting.has(id)) throw new Error("连线成环，无法自动生成");
    visiting.add(id);
    for (const src of incoming.get(id) ?? []) {
      if (byId.has(src)) visit(src);
    }
    visiting.delete(id);
    visited.add(id);
    const n = byId.get(id);
    if (n) order.push(n);
  }
  visit(targetId);
  return order.filter((n) => n.id !== targetId);
}

// 上游产物（带目标端口）
export type UpstreamProduct = { port: string; kind: string; text?: string; assetId?: string };

export function nodeHasResult(node: CanvasRFNode): boolean {
  const d = node.data;
  if (d.type === "TEXT") return typeof d.resultText === "string" && d.resultText.length > 0;
  return !!(d.resultAssetId || d.assetId);
}
