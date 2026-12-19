// 客户端节点生成编排：构建 payload、提交轮询、产物解析、上游拓扑排序、参考素材解析。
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

export async function pollJob(jobId: string, opts?: { timeoutMs?: number }) {
  const deadline = opts?.timeoutMs ? Date.now() + opts.timeoutMs : 0;
  for (;;) {
    const res = await fetch(`/api/jobs/${jobId}`);
    const d = await res.json();
    const job = d.job;
    if (!job) throw new Error("任务不存在");
    if (job.status === "SUCCESS") return job;
    if (job.status === "FAILED" || job.status === "CANCELLED") {
      throw new Error(job.error || "生成失败");
    }
    if (deadline && Date.now() > deadline) {
      throw new Error("任务超时，请确认 worker 是否运行");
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

// @ 引用项（节点 / 素材 / 卡）
export type RefItem = { id: string; name: string; kind: string; type: "asset" | "card" | "node" };

// 从 node.data 读取选项并构建 payload（含格式注入与冲突清洗）。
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
      prompt: hidden + rawPrompt,
      text: rawPrompt,
      mode: audioMode,
      language: audioLang,
      sampleRate: audioRate,
      format: audioFormat,
    };
  }

  const bindings = d.bindings as Record<string, unknown> | undefined;
  const references = (d.refs as RefItem[] | undefined)
    ?.filter((r) => r.type !== "node")
    .map((r) => ({ id: r.id, kind: r.type }));

  return { type, modelId, payload, bindings, references };
}

// 收集某节点的「直接上游产物」：统一输入口按类型归集。
export type UpstreamProduct = { port: string; kind: string; text?: string; assetId?: string };

export function collectDirectUpstream(
  nodeId: string,
  nodes: CanvasRFNode[],
  edges: CanvasRFEdge[],
): { text: string[]; imageIds: string[]; videoIds: string[]; audioIds: string[] } {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const text: string[] = [];
  const imageIds: string[] = [];
  const videoIds: string[] = [];
  const audioIds: string[] = [];
  for (const e of edges) {
    if (e.target !== nodeId) continue;
    const src = byId.get(e.source);
    if (!src) continue;
    const product = resolveNodeProduct(src);
    if (product.kind === "text" && product.text) text.push(product.text);
    else if (product.kind === "image" && product.assetId) imageIds.push(product.assetId);
    else if (product.kind === "video" && product.assetId) videoIds.push(product.assetId);
    else if (product.kind === "audio" && product.assetId) audioIds.push(product.assetId);
  }
  return { text, imageIds, videoIds, audioIds };
}

// 视频节点的参考素材解析结果
export type VideoResolvedRefs = {
  mode: "text" | "first" | "last" | "reference";
  firstFrameId?: string;
  lastFrameId?: string;
  refImageIds: string[];
  refVideoIds: string[];
  refAudioIds: string[];
  text: string[];
  prompt: string; // 已去掉首尾帧指令、已把 @节点名/素材名 改写为 @图片N/@视频N/@音频N
  conflict: boolean; // 首尾帧与参考素材并存
};

type MediaInfo = { kind: "image" | "video" | "audio" | "text"; assetId?: string };

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// 从提示词中移除「首帧：@name」/「尾帧：@name」指令，返回 (剩余提示词, firstFrameId, lastFrameId)
function resolveFrameDirectives(
  prompt: string,
  names: string[],
  mediaByName: Map<string, MediaInfo>,
): { prompt: string; firstFrameId?: string; lastFrameId?: string } {
  let out = prompt;
  let firstFrameId: string | undefined;
  let lastFrameId: string | undefined;
  for (const name of names) {
    const m = mediaByName.get(name);
    if (!m || m.kind !== "image" || !m.assetId) continue;
    const re = new RegExp(`(首帧|尾帧)[：:][\\s]*@${escapeRegExp(name)}`, "g");
    const hits = [...out.matchAll(re)];
    for (const hit of hits) {
      if (hit[1] === "首帧" && !firstFrameId) firstFrameId = m.assetId;
      if (hit[1] === "尾帧" && !lastFrameId) lastFrameId = m.assetId;
    }
    if (hits.length) out = out.replace(re, "");
  }
  return { prompt: out, firstFrameId, lastFrameId };
}

// 把提示词中的 @节点名/@素材名（图片/视频/音频）按第一次出现顺序改写为 @图片N/@视频N/@音频N；
// 文本节点的 @ 名去掉（内容单独拼进提示词）。返回改写后的提示词与各类型素材顺序。
function rewriteMentions(
  prompt: string,
  names: string[],
  mediaByName: Map<string, MediaInfo>,
): { prompt: string; refImageIds: string[]; refVideoIds: string[]; refAudioIds: string[]; mentioned: Set<string> } {
  let out = prompt;
  const counters: Record<"text" | "image" | "video" | "audio", number> = { text: 0, image: 0, video: 0, audio: 0 };
  const tagByName = new Map<string, string>();
  const refImageIds: string[] = [];
  const refVideoIds: string[] = [];
  const refAudioIds: string[] = [];
  const mentioned = new Set<string>();

  // 先去掉文本节点的 @ 名
  for (const name of names) {
    const m = mediaByName.get(name);
    if (m?.kind === "text") {
      out = out.split(`@${name}`).join("");
    }
  }

  let pos = 0;
  while (pos < out.length) {
    const at = out.indexOf("@", pos);
    if (at < 0) break;
    let matched: { name: string; media: MediaInfo } | null = null;
    for (const name of names) {
      const m = mediaByName.get(name);
      if (!m || m.kind === "text" || !m.assetId) continue;
      if (out.startsWith(`@${name}`, at)) {
        const next = out[at + 1 + name.length];
        if (!next || !/[\w\u4e00-\u9fa5]/.test(next)) {
          matched = { name, media: m };
          break;
        }
      }
    }
    if (!matched) {
      pos = at + 1;
      continue;
    }
    let tag = tagByName.get(matched.name);
    if (!tag) {
      counters[matched.media.kind] += 1;
      tag =
        matched.media.kind === "image"
          ? `@图片${counters.image}`
          : matched.media.kind === "video"
            ? `@视频${counters.video}`
            : `@音频${counters.audio}`;
      tagByName.set(matched.name, tag);
      const id = matched.media.assetId!;
      if (!mentioned.has(id)) {
        mentioned.add(id);
        if (matched.media.kind === "image") refImageIds.push(id);
        else if (matched.media.kind === "video") refVideoIds.push(id);
        else refAudioIds.push(id);
      }
    }
    out = out.slice(0, at) + tag + out.slice(at + 1 + matched.name.length);
    pos = at + tag.length;
  }

  return { prompt: out, refImageIds, refVideoIds, refAudioIds, mentioned };
}

// 解析视频节点的参考素材（首尾帧 / 全模态参考）与改写后的提示词。
export function resolveVideoReferences(
  node: CanvasRFNode,
  nodes: CanvasRFNode[],
  edges: CanvasRFEdge[],
): VideoResolvedRefs {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const refs = (node.data.refs as RefItem[] | undefined) ?? [];
  const rawPrompt = (node.data.prompt as string) ?? "";

  const mediaByName = new Map<string, MediaInfo>();
  for (const r of refs) {
    if (r.type === "node") {
      const src = byId.get(r.id);
      if (!src) continue;
      const p = resolveNodeProduct(src);
      if (p.kind === "text") mediaByName.set(r.name, { kind: "text" });
      else if (p.kind === "image" || p.kind === "video" || p.kind === "audio") {
        if (p.assetId) mediaByName.set(r.name, { kind: p.kind, assetId: p.assetId });
      }
    } else if (r.type === "asset") {
      const kind: MediaInfo["kind"] =
        r.kind === "IMAGE" ? "image" : r.kind === "VIDEO" ? "video" : r.kind === "AUDIO" ? "audio" : "text";
      mediaByName.set(r.name, kind === "text" ? { kind: "text" } : { kind, assetId: r.id });
    }
    // card：服务端解析，客户端不做编号
  }
  const names = [...mediaByName.keys()].sort((a, b) => b.length - a.length);

  const frames = resolveFrameDirectives(rawPrompt, names, mediaByName);
  const rewrite = rewriteMentions(frames.prompt, names, mediaByName);

  // 已连接但未 @ 的素材，排在已 @ 的后面（按连线顺序）
  const upstream = collectDirectUpstream(node.id, nodes, edges);
  const appendUnique = (list: string[], ids: string[], mentioned: Set<string>, frames: Set<string>) => {
    for (const id of ids) {
      if (!mentioned.has(id) && !frames.has(id) && !list.includes(id)) list.push(id);
    }
  };
  const frameIds = new Set<string>([frames.firstFrameId, frames.lastFrameId].filter(Boolean) as string[]);
  appendUnique(rewrite.refImageIds, upstream.imageIds, rewrite.mentioned, frameIds);
  appendUnique(rewrite.refVideoIds, upstream.videoIds, rewrite.mentioned, frameIds);
  appendUnique(rewrite.refAudioIds, upstream.audioIds, rewrite.mentioned, frameIds);

  const hasFirstLast = !!(frames.firstFrameId || frames.lastFrameId);
  const hasRef =
    rewrite.refImageIds.length > 0 || rewrite.refVideoIds.length > 0 || rewrite.refAudioIds.length > 0;

  let mode: VideoResolvedRefs["mode"] = "text";
  if (hasFirstLast) mode = frames.lastFrameId ? "last" : "first";
  else if (hasRef) mode = "reference";

  return {
    mode,
    firstFrameId: frames.firstFrameId,
    lastFrameId: frames.lastFrameId,
    refImageIds: rewrite.refImageIds,
    refVideoIds: rewrite.refVideoIds,
    refAudioIds: rewrite.refAudioIds,
    text: upstream.text,
    prompt: rewrite.prompt,
    conflict: hasFirstLast && hasRef,
  };
}

// 构建视频节点的最终 payload（含提示词组装与格式注入）。mode 可覆盖（用于冲突弹窗选择）。
export function buildVideoPayload(
  node: CanvasRFNode,
  nodes: CanvasRFNode[],
  edges: CanvasRFEdge[],
  modeOverride?: "first" | "reference",
): { modelId: string; payload: Record<string, unknown> } {
  const d = node.data;
  const modelId = (d.modelId as string) ?? "";
  const videoRatio = (d.videoRatio as string) ?? "16:9";
  const videoRes = (d.videoRes as string) ?? "720p";
  const videoDur = (d.videoDur as number) ?? 5;
  const videoCamera = (d.videoCamera as string) ?? "";

  const vr = resolveVideoReferences(node, nodes, edges);
  let firstFrameId = vr.firstFrameId;
  let lastFrameId = vr.lastFrameId;
  let refImageIds = vr.refImageIds;
  let refVideoIds = vr.refVideoIds;
  let refAudioIds = vr.refAudioIds;
  if (modeOverride === "first") {
    refImageIds = [];
    refVideoIds = [];
    refAudioIds = [];
  } else if (modeOverride === "reference") {
    firstFrameId = undefined;
    lastFrameId = undefined;
  }

  const o = { ratio: videoRatio, seconds: videoDur, resolution: videoRes, camera: videoCamera || undefined };
  const r = cleanFormatConflicts(vr.prompt, "VIDEO", o);
  const hidden = hiddenPromptFor("VIDEO");
  const isFrameMode = !!(firstFrameId || lastFrameId);
  let finalPrompt =
    hidden + r.prompt + (vr.text.length ? `\n${vr.text.join("\n")}` : "") + renderFormatSuffix("VIDEO", o);
  // 首尾帧模式下，参考素材不会发送，去掉提示词里残留的 @图片N/@视频N/@音频N 标签
  if (isFrameMode) finalPrompt = finalPrompt.replace(/@(图片|视频|音频)\d+/g, "");
  const dim = VIDEO_DIMS[videoRatio] ?? VIDEO_DIMS["16:9"];

  const payload: Record<string, unknown> = {
    prompt: finalPrompt,
    seconds: videoDur,
    ratio: videoRatio,
    resolution: videoRes,
    camera: videoCamera || undefined,
    width: dim.width,
    height: dim.height,
    ...(firstFrameId ? { firstFrameId, firstFrameUrl: assetUrl(firstFrameId) } : {}),
    ...(lastFrameId ? { lastFrameId, lastFrameUrl: assetUrl(lastFrameId) } : {}),
    ...(refImageIds.length ? { refImageIds } : {}),
    ...(refVideoIds.length ? { refVideoIds } : {}),
    ...(refAudioIds.length ? { refAudioIds } : {}),
  };
  return { modelId, payload };
}

// 提交 + 轮询，返回产物
export async function runNodeGeneration(
  node: CanvasRFNode,
  ctx?: { text?: string[]; imageIds?: string[]; videoIds?: string[]; audioIds?: string[]; voiceAssetId?: string },
  nodes?: CanvasRFNode[],
  edges?: CanvasRFEdge[],
): Promise<{ assetId?: string; text?: string }> {
  if (!GENERATABLE.has(node.data.type)) throw new Error("该节点类型不支持自动生成");

  let type: NodeType;
  let modelId: string;
  let payload: Record<string, unknown>;
  let bindings: Record<string, unknown> | undefined;
  let references: { id: string; kind: string }[] | undefined;

  if (node.data.type === "VIDEO" && nodes && edges) {
    const built = buildVideoPayload(node, nodes, edges);
    type = "VIDEO";
    modelId = built.modelId;
    payload = built.payload;
    bindings = node.data.bindings as Record<string, unknown> | undefined;
    references = ((node.data.refs as RefItem[] | undefined) ?? [])
      .filter((r) => r.type !== "node")
      .map((r) => ({ id: r.id, kind: r.type }));
  } else {
    const built = buildNodePayload(node);
    type = built.type;
    modelId = built.modelId;
    payload = built.payload;
    bindings = built.bindings;
    references = built.references;

    // 注入上游上下文：文本 / 参考图 / 音色
    if (ctx?.text?.length) {
      const p = String(payload.prompt ?? "");
      payload.prompt = p ? `${p}\n${ctx.text.join("\n")}` : ctx.text.join("\n");
    }
    if (type === "IMAGE" && ctx?.imageIds?.length) {
      const existing = (payload.refImageIds as string[] | undefined) ?? [];
      payload.refImageIds = [...existing, ...ctx.imageIds];
      const urls = ctx.imageIds.map((id) => assetUrl(id));
      const u = (payload.refImageUrls as string[] | undefined) ?? [];
      payload.refImageUrls = [...u, ...urls];
    }
    if (type === "AUDIO" && ctx?.voiceAssetId) {
      payload.voiceId = ctx.voiceAssetId;
    }
  }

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
  const job = await pollJob(dd.job.id, { timeoutMs: 10 * 60 * 1000 });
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

export function nodeHasResult(node: CanvasRFNode): boolean {
  const d = node.data;
  if (d.type === "TEXT") {
    return (typeof d.resultText === "string" && d.resultText.length > 0)
      || (typeof d.prompt === "string" && d.prompt.length > 0);
  }
  return !!(d.resultAssetId || d.assetId);
}
