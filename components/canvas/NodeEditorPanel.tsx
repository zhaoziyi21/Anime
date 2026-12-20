"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, Wand2, Trash2, Maximize2 } from "lucide-react";
import type { CanvasRFNode, CanvasRFEdge, NodeResult } from "@/lib/canvasTypes";
import { NODE_TYPE_LABELS, type NodeType } from "@/lib/nodeTypes";
import {
  IMAGE_QUALITIES,
  imageQualityPrefix,
  renderFormatSuffix,
  cleanFormatConflicts,
  type ImageQuality,
} from "@/lib/promptFormat";
import {
  IMG_DIMS,
  VIDEO_DIMS,
  pollJob,
  runNodeGeneration,
  resolveNodeProduct,
  upstreamOrder,
  nodeHasResult,
  collectDirectUpstream,
  resolveVideoReferences,
  buildVideoPayload,
  type UpstreamProduct,
  type RefItem,
} from "@/lib/nodeGenerate";
import { hiddenPromptFor, TEXT_MODES, type TextMode } from "@/lib/nodeDefaults";
import { defaultTargetPort } from "@/lib/nodePorts";
import { randomUUID } from "@/lib/uuid";

type Model = {
  id: string;
  name: string;
  vendor: string;
  capability: string;
  strong: string;
  maxVideoSeconds?: number;
  videoResolutions?: string[];
  supportsReferenceVideo?: boolean;
  supportsReferenceAudio?: boolean;
  supportsVision?: boolean;
  mock?: boolean;
  pricing: Record<string, Record<string, number> | undefined>;
};

const CAPABILITY_OF: Partial<Record<NodeType, string>> = {
  TEXT: "text",
  IMAGE: "image",
  VIDEO: "video",
  AUDIO: "audio",
};

const CAMERA_MOVES = [
  "推镜",
  "拉镜",
  "摇镜",
  "跟镜",
  "俯拍",
  "仰拍",
  "固定机位",
  "环绕",
  "升格",
  "手持晃动",
];

const AUDIO_LANGS = ["中文", "英文", "日文", "韩文"];
const SAMPLE_RATES = [8000, 16000, 24000, 48000];

export function NodeEditorPanel({
  node,
  nodes,
  edges,
  position,
  onClose,
  onChange,
  onUpdateNode,
  onConnectRef,
  onSpawn,
  onDelete,
}: {
  node: CanvasRFNode;
  nodes: CanvasRFNode[];
  edges: CanvasRFEdge[];
  position?: { left: number; top: number };
  onClose: () => void;
  onChange: (patch: Record<string, unknown>) => void;
  onUpdateNode: (id: string, patch: Record<string, unknown>) => void;
  onConnectRef: (sourceId: string) => void;
  onSpawn: (type: NodeType, data: Record<string, unknown>, pos?: { x: number; y: number }) => void;
  onDelete: () => void;
}) {
  const type = node.data.type;
  const capability = CAPABILITY_OF[type];

  const [label, setLabel] = useState<string>((node.data.label as string) ?? "");
  const [prompt, setPrompt] = useState<string>((node.data.prompt as string) ?? "");
  const [textMode, setTextMode] = useState<TextMode | undefined>(
    (node.data.textMode as TextMode) ?? undefined,
  );
  const [refs, setRefs] = useState<RefItem[]>((node.data.refs as RefItem[]) ?? []);
  const [models, setModels] = useState<Model[]>([]);
  const [modelId, setModelId] = useState<string>((node.data.modelId as string) ?? "");
  const [jobId, setJobId] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(
    typeof (node.data.activeJobProgress as number | undefined) === "number"
      ? (node.data.activeJobProgress as number)
      : null,
  );
  const [jobStatus, setJobStatus] = useState<string>(
    (node.data.activeJobStatus as string | undefined) ?? "",
  );
  const [genError, setGenError] = useState("");
  const [corrections, setCorrections] = useState<string[]>([]);
  const [queuedHint, setQueuedHint] = useState(false);
  const [visionModelId, setVisionModelId] = useState("");
  const [busyReverse, setBusyReverse] = useState(false);
  const [results, setResults] = useState<NodeResult[]>((node.data.results as NodeResult[]) ?? []);
  const [modifyBaseId, setModifyBaseId] = useState((node.data.modifyBaseId as string) ?? "");
  const [showMention, setShowMention] = useState(false);
  const [mentions, setMentions] = useState<RefItem[]>([]);
  const [mentionFilter, setMentionFilter] = useState("");
  const [zoomPrompt, setZoomPrompt] = useState(false);
  const [preview, setPreview] = useState<{ kind: string; assetId?: string; text?: string } | null>(null);
  const [savedAssets, setSavedAssets] = useState<Record<string, boolean>>({});
  const [saveMsg, setSaveMsg] = useState("");
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const mentionAtRef = useRef(-1); // @ 的起始下标，用于在提示词任意位置插入
  const mentionCursorRef = useRef(-1); // 触发 @ 时的光标位置，用于保留 @ 之后的尾部文本
  const mentionDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mentionAnchorRef = useRef<HTMLDivElement | null>(null); // 触发 @ 的主输入框容器，用于定位下拉框
  const zoomAnchorRef = useRef<HTMLDivElement | null>(null); // 放大输入框容器（同样可触发 @）
  const mentionListRef = useRef<HTMLDivElement | null>(null); // 下拉框本体（Portal）
  const [mentionPos, setMentionPos] = useState<{ left: number; top: number; width: number } | null>(null);

  // 高级选项（直接从 node.data 初始化，避免首帧闪烁，也避免默认值覆盖已存值）
  const [imgRatio, setImgRatio] = useState((node.data.imgRatio as string) ?? "1:1");
  const [imgQuality, setImgQuality] = useState<ImageQuality>(
    (node.data.imgQuality as ImageQuality) ?? "standard",
  );
  const [imgCount, setImgCount] = useState((node.data.imgCount as number) ?? 1);
  const [videoRatio, setVideoRatio] = useState((node.data.videoRatio as string) ?? "16:9");
  const [videoRes, setVideoRes] = useState<"480p" | "720p" | "1080p">(
    (node.data.videoRes as "480p" | "720p" | "1080p") ?? "720p",
  );
  const [videoDur, setVideoDur] = useState((node.data.videoDur as number) ?? 5);
  const [videoDurCustom, setVideoDurCustom] = useState(
    !([5, 10, 15].includes((node.data.videoDur as number) ?? 5)),
  );
  const [videoCamera, setVideoCamera] = useState((node.data.videoCamera as string) ?? "");
  const [audioMode, setAudioMode] = useState<"tts" | "voice" | "music">(
    (node.data.audioMode as "tts" | "voice" | "music") ?? "tts",
  );
  const [audioLang, setAudioLang] = useState((node.data.audioLang as string) ?? "中文");
  const [audioRate, setAudioRate] = useState((node.data.audioRate as number) ?? 16000);
  const [audioFormat, setAudioFormat] = useState<"wav" | "mp3" | "ogg_opus">(
    (node.data.audioFormat as "wav" | "mp3" | "ogg_opus") ?? "mp3",
  );

  // 一致性绑定（图片/视频）：直接从 node.data 初始化
  const [cards, setCards] = useState<Record<string, { id: string; name: string }[]>>({});
  const savedBindings = node.data.bindings as Record<string, unknown> | undefined;
  const [bindRole, setBindRole] = useState<string[]>((savedBindings?.roleCardIds as string[] | undefined) ?? []);
  const [bindScene, setBindScene] = useState<string[]>((savedBindings?.sceneCardIds as string[] | undefined) ?? []);
  const [bindItem, setBindItem] = useState<string[]>((savedBindings?.itemCardIds as string[] | undefined) ?? []);
  const [bindStyle, setBindStyle] = useState((savedBindings?.styleCardId as string | undefined) ?? "");
  // 首尾帧/参考模式冲突弹窗
  const [conflictDialog, setConflictDialog] = useState<{ onFirst: () => void; onReference: () => void } | null>(null);
  // 时长超过模型上限的提示弹窗
  const [durLimitMsg, setDurLimitMsg] = useState<string | null>(null);

  useEffect(() => {
    setLabel((node.data.label as string) ?? "");
    setPrompt((node.data.prompt as string) ?? "");
    setTextMode((node.data.textMode as TextMode) ?? undefined);
    setModelId((node.data.modelId as string) ?? "");
    setImgRatio((node.data.imgRatio as string) ?? "1:1");
    setImgQuality((node.data.imgQuality as ImageQuality) ?? "standard");
    setImgCount((node.data.imgCount as number) ?? 1);
    setVideoRatio((node.data.videoRatio as string) ?? "16:9");
    setVideoRes((node.data.videoRes as "480p" | "720p" | "1080p") ?? "720p");
    setVideoDur((node.data.videoDur as number) ?? 5);
    setVideoDurCustom(!([5, 10, 15].includes((node.data.videoDur as number) ?? 5)));
    setVideoCamera((node.data.videoCamera as string) ?? "");
    setAudioMode((node.data.audioMode as "tts" | "voice" | "music") ?? "tts");
    setAudioLang((node.data.audioLang as string) ?? "中文");
    setAudioRate((node.data.audioRate as number) ?? 16000);
    setAudioFormat((node.data.audioFormat as "wav" | "mp3" | "ogg_opus") ?? "mp3");
    setResults((node.data.results as NodeResult[]) ?? []);
    setModifyBaseId((node.data.modifyBaseId as string) ?? "");
    const b = node.data.bindings as Record<string, unknown> | undefined;
    setBindRole((b?.roleCardIds as string[] | undefined) ?? []);
    setBindScene((b?.sceneCardIds as string[] | undefined) ?? []);
    setBindItem((b?.itemCardIds as string[] | undefined) ?? []);
    setBindStyle((b?.styleCardId as string | undefined) ?? "");

    // 面板重新打开时，若该节点仍有运行中的任务，恢复进度显示与轮询（避免进度条断档）
    const activeJobId = node.data.activeJobId as string | undefined;
    if (activeJobId) {
      const p = node.data.activeJobProgress as number | undefined;
      const s = node.data.activeJobStatus as string | undefined;
      setProgress(typeof p === "number" ? p : 0);
      startJobPolling(activeJobId, s || "QUEUED");
      // 面板接管显示后，清除节点卡片上的进度，避免与面板进度条重复
      onChange({ activeJobProgress: null, activeJobStatus: "" });
    }
  }, [node.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // 选项变更即持久化到 node.data（供自动拓扑/加载读取）；跳过首次挂载，避免用默认值覆盖已存值
  const optsMounted = useRef(false);
  useEffect(() => {
    if (!optsMounted.current) {
      optsMounted.current = true;
      return;
    }
    onChange({
      modelId,
      imgRatio,
      imgQuality,
      imgCount,
      videoRatio,
      videoRes,
      videoDur,
      videoCamera,
      audioMode,
      audioLang,
      audioRate,
      audioFormat,
      modifyBaseId,
      bindings: {
        roleCardIds: bindRole,
        sceneCardIds: bindScene,
        itemCardIds: bindItem,
        styleCardId: bindStyle || undefined,
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelId, imgRatio, imgQuality, imgCount, videoRatio, videoRes, videoDur, videoCamera, audioMode, audioLang, audioRate, audioFormat, modifyBaseId, bindRole, bindScene, bindItem, bindStyle]);

  useEffect(() => {
    fetch("/api/models")
      .then((r) => r.json())
      .then((d) => setModels(d.models ?? []));
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  // 模型切换后，若当前清晰度不被所选模型支持，回退到 720p（所有视频模型均支持）
  useEffect(() => {
    const m = models.find((x) => x.id === modelId);
    const allowed = m?.videoResolutions;
    if (allowed && allowed.length && !allowed.includes(videoRes)) {
      setVideoRes("720p");
    }
  }, [modelId, models]); // eslint-disable-line react-hooks/exhaustive-deps

  // 模型切换后，若当前时长超过所选模型上限，回退到上限并提示
  useEffect(() => {
    const m = models.find((x) => x.id === modelId);
    const max = m?.maxVideoSeconds;
    if (max && videoDur > max) {
      setVideoDur(max);
      setDurLimitMsg(`当前模型「${m.name}」最长支持 ${max} 秒，已自动调整为 ${max} 秒。`);
    }
  }, [modelId, models]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (capability === "image" || capability === "video") {
      Promise.all(
        (["ROLE", "SCENE", "ITEM", "STYLE"] as const).map(async (t) => {
          const r = await fetch(`/api/cards?type=${t}`);
          const d = await r.json().catch(() => ({ cards: [] }));
          return [t, d.cards ?? []] as const;
        }),
      ).then((entries) => setCards(Object.fromEntries(entries)));
    }
  }, [capability]);

  // 下拉框用 Portal 渲染到 body，脱离面板 overflow 裁剪；这里跟随输入框位置
  useLayoutEffect(() => {
    if (!showMention) return;
    const el = (zoomPrompt ? zoomAnchorRef : mentionAnchorRef).current;
    if (!el) return;
    const update = () => {
      const r = el.getBoundingClientRect();
      setMentionPos({ left: r.left, top: r.bottom, width: r.width });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true); // 捕获面板内部滚动
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [showMention, zoomPrompt]);

  // 点击输入框或下拉框以外区域时关闭下拉框（Portal 脱离面板后需要自行处理）
  useEffect(() => {
    if (!showMention) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      const anchor = (zoomPrompt ? zoomAnchorRef : mentionAnchorRef).current;
      if (anchor?.contains(t)) return;
      if (mentionListRef.current?.contains(t)) return;
      setShowMention(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [showMention, zoomPrompt]);

  const availableModels = models.filter((m) => m.capability === capability);
  const visionModels = models.filter((m) => m.capability === "vision");
  const selectedModel = availableModels.find((m) => m.id === modelId);
  const allowedVideoResolutions: string[] = selectedModel?.videoResolutions ?? [
    "480p",
    "720p",
    "1080p",
  ];

  // 设置视频时长：钳制到 1~15 秒；超过所选模型上限时回退到上限并弹出提示
  function applyVideoDur(next: number) {
    const v = Math.min(15, Math.max(1, next));
    const max = selectedModel?.maxVideoSeconds;
    if (max && v > max) {
      setVideoDur(max);
      setDurLimitMsg(`当前模型「${selectedModel?.name ?? "所选模型"}」最长支持 ${max} 秒，已自动调整为 ${max} 秒。`);
    } else {
      setVideoDur(v);
    }
  }

  const estimate = useCallback((): number => {
    const m = availableModels.find((x) => x.id === modelId);
    if (!m) return 0;
    if (capability === "text") {
      const tokens = Math.ceil(prompt.length / 4) + 1024;
      return Math.max(1, Math.ceil((tokens / 1000) * (m.pricing.text?.perKTokenCents ?? 0)));
    }
    if (capability === "image") {
      return (m.pricing.image?.perImageCents ?? 0) * (imgCount || 1);
    }
    if (capability === "video") {
      return Math.max(1, Math.ceil((m.pricing.video?.perSecondCents ?? 0) * videoDur));
    }
    if (capability === "audio") {
      const chars = Math.max(1, prompt.length);
      return Math.max(1, Math.ceil((m.pricing.audio?.perKCharCents ?? 0) * (chars / 1000)));
    }
    return 0;
  }, [availableModels, modelId, capability, prompt, imgCount, videoDur]);

  // 轮询任务进度并写回结果（面板打开时用；面板关闭后由画布级轮询器接管）
  function startJobPolling(jid: string, initialStatus = "QUEUED") {
    setJobId(jid);
    setQueuedHint(false);
    setJobStatus(initialStatus);
    const startedAt = Date.now();
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = setInterval(async () => {
      const jr = await fetch(`/api/jobs/${jid}`);
      const jd = await jr.json();
      const job = jd.job;
      if (!job) return;
      setProgress(job.progress);
      setJobStatus(job.status);
      // 排队超过 10 秒说明没有 worker 在消费队列，避免一直无声转圈
      if (job.status === "QUEUED" && Date.now() - startedAt > 10_000) setQueuedHint(true);
      if (job.status === "SUCCESS") {
        clearInterval(pollRef.current!);
        pollRef.current = null;
        setProgress(null);
        setQueuedHint(false);
        appendResult({ assetId: job.result?.assetId, text: job.result?.text });
        onChange({ activeJobId: null });
      } else if (job.status === "FAILED" || job.status === "CANCELLED") {
        clearInterval(pollRef.current!);
        pollRef.current = null;
        setProgress(null);
        setQueuedHint(false);
        setGenError(job.error || "生成失败");
        onChange({ activeJobId: null });
      }
    }, 1000);
  }

  async function generate(modeOverride?: "first" | "reference") {
    if (!modelId) {
      setGenError("请先选择模型");
      return;
    }
    if (capability === "text" && !textMode) {
      setGenError("请先选择生成模式");
      return;
    }
    setGenError("");
    setProgress(0);

    // 自动拓扑：按拓扑序先生成未生成的上游节点，失败则整链中断
    let incoming: UpstreamProduct[] = [];
    let currentNodes = nodes;
    try {
      const ups = upstreamOrder(node.id, nodes, edges);
      for (const up of ups) {
        if (!["TEXT", "IMAGE", "VIDEO", "AUDIO"].includes(up.data.type)) continue;
        let product = resolveNodeProduct(up);
        if (!nodeHasResult(up)) {
          const ctx = collectDirectUpstream(up.id, currentNodes, edges);
          const r = await runNodeGeneration(up, ctx, currentNodes, edges);
          onUpdateNode(up.id, {
            ...(r.assetId ? { resultAssetId: r.assetId } : {}),
            ...(r.text ? { resultText: r.text } : {}),
            activeJobId: null,
          });
          currentNodes = currentNodes.map((n) =>
            n.id === up.id
              ? {
                  ...n,
                  data: {
                    ...n.data,
                    ...(r.assetId ? { resultAssetId: r.assetId } : {}),
                    ...(r.text ? { resultText: r.text } : {}),
                  },
                }
              : n,
          );
          product = { kind: product.kind, ...r };
        }
        const inEdge = edges.find((e) => e.target === node.id && e.source === up.id);
        // 仅把「直接上游」注入最终目标；传递层级的上游只用于生成中间节点，避免文本越层泄漏
        if (!inEdge) continue;
        const port = inEdge.data?.targetPort ?? inEdge.targetHandle ?? "input";
        incoming.push({ port, kind: product.kind, text: product.text, assetId: product.assetId });
      }
    } catch (e) {
      setGenError(`上游生成失败，已中断：${e instanceof Error ? e.message : "未知错误"}`);
      setProgress(null);
      return;
    }

    const upstreamText = incoming.filter((i) => i.kind === "text" && i.text).map((i) => i.text as string);
    const upstreamImages = incoming.filter((i) => i.kind === "image" && i.assetId).map((i) => i.assetId as string);
    const upstreamAudios = incoming.filter((i) => i.kind === "audio" && i.assetId).map((i) => i.assetId as string);

    // 多模态文本：把连线图片真正发给模型；所选文本模型须支持「看图」
    if (capability === "text" && upstreamImages.length && selectedModel && !selectedModel.supportsVision) {
      setGenError("当前文本模型不支持图片输入，请更换支持视觉的模型或移除图片连线");
      setProgress(null);
      return;
    }

    // 选项唯一权威：清洗提示词中与选项冲突的格式关键词，并注入格式参数
    const hidden = hiddenPromptFor(type, textMode);
    // 剥离未解析的 @ 引用文本：节点引用走连线传递；视频/音频引用无法注入内容
    let genPrompt = prompt;
    for (const r of refs) {
      if (r.type === "node" || (r.type === "asset" && (r.kind === "VIDEO" || r.kind === "AUDIO"))) {
        genPrompt = genPrompt.split(`@${r.name}`).join("");
      }
    }
    const corrs: string[] = [];
    let finalPrompt = genPrompt;
    let audioText = genPrompt; // 音频：待朗读 / 生成正文（不含默认词）
    if (capability === "image") {
      const o = { ratio: imgRatio, imageQuality: imgQuality };
      const r = cleanFormatConflicts(genPrompt, type, o);
      finalPrompt = hidden + imageQualityPrefix(imgQuality) + r.prompt + (upstreamText.length ? `\n${upstreamText.join("\n")}` : "") + renderFormatSuffix(type, o);
      corrs.push(...r.corrections);
    } else if (capability === "audio") {
      audioText = genPrompt + (upstreamText.length ? `\n${upstreamText.join("\n")}` : "");
      finalPrompt = hidden + audioText;
    } else {
      // 文本：默认词 + 用户描述（不加引导词），再拼上游文本
      finalPrompt = hidden ? hidden + (genPrompt ? `\n\n${genPrompt}` : "") : genPrompt || "";
      if (upstreamText.length) {
        finalPrompt = finalPrompt ? `${finalPrompt}\n${upstreamText.join("\n")}` : upstreamText.join("\n");
      }
    }
    setCorrections(corrs);

    const bindings =
      capability === "image" || capability === "video"
        ? { roleCardIds: bindRole, sceneCardIds: bindScene, itemCardIds: bindItem, styleCardId: bindStyle || undefined }
        : undefined;
    const references = refs.filter((r) => r.type !== "node").map((r) => ({ id: r.id, kind: r.type }));

    // 视频：解析首尾帧 / 参考素材；冲突时弹窗二选一
    if (capability === "video") {
      const vr = resolveVideoReferences(node, currentNodes, edges);
      if (vr.conflict && !modeOverride) {
        setConflictDialog({
          onFirst: () => {
            setConflictDialog(null);
            void generate("first");
          },
          onReference: () => {
            setConflictDialog(null);
            void generate("reference");
          },
        });
        setProgress(null);
        return;
      }
      const built = buildVideoPayload(node, currentNodes, edges, modeOverride);
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type,
          modelId,
          payload: built.payload,
          ...(bindings ? { bindings } : {}),
          ...(references.length ? { references } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setGenError(data.error || "提交失败");
        setProgress(null);
        return;
      }
      const jid = data.job.id;
      onChange({ modelId, activeJobId: jid });
      startJobPolling(jid);
      return;
    }

    const allRefImages = modifyBaseId ? [...upstreamImages, modifyBaseId] : upstreamImages;
    if (modifyBaseId) setModifyBaseId("");

    // 图片生成数量 > 1：逐个生成并自动新建节点排版
    if (capability === "image" && imgCount > 1) {
      const d = IMG_DIMS[imgRatio] ?? IMG_DIMS["1:1"];
      try {
        for (let i = 0; i < imgCount; i++) {
          setProgress(Math.round((i / imgCount) * 100));
          const res = await fetch("/api/generate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              type,
              modelId,
              payload: {
                prompt: finalPrompt,
                count: 1,
                width: d.width,
                height: d.height,
                ...(allRefImages.length
                  ? { refImageIds: allRefImages, refImageUrls: allRefImages.map((id) => `${window.location.origin}/api/files/${id}`) }
                  : {}),
              },
              ...(bindings ? { bindings } : {}),
              ...(references.length ? { references } : {}),
            }),
          });
          const dd = await res.json();
          if (!res.ok) throw new Error(dd.error || "提交失败");
          onChange({ activeJobId: dd.job.id });
          const job = await pollJob(dd.job.id, { timeoutMs: 10 * 60 * 1000 });
          const assetId = job.result?.assetId;
          if (i === 0) {
            onChange({ modelId });
            appendResult({ assetId });
          } else {
            onSpawn(
              "IMAGE",
              { type: "IMAGE", resultAssetId: assetId },
              {
                x: node.position.x + (i % 3) * 220,
                y: node.position.y + Math.floor(i / 3) * 180,
              },
            );
          }
        }
      } catch (e) {
        setGenError(e instanceof Error ? e.message : "生成失败");
      } finally {
        setProgress(null);
        onChange({ activeJobId: null });
      }
      return;
    }

    let payload: Record<string, unknown>;
    if (capability === "text") {
      payload = {
        prompt: finalPrompt,
        maxTokens: 1024,
        ...(upstreamImages.length ? { imageIds: upstreamImages } : {}),
      };
    } else if (capability === "image") {
      const d = IMG_DIMS[imgRatio] ?? IMG_DIMS["1:1"];
      payload = {
        prompt: finalPrompt,
        count: imgCount,
        width: d.width,
        height: d.height,
        ...(allRefImages.length
          ? { refImageIds: allRefImages, refImageUrls: allRefImages.map((id) => `${window.location.origin}/api/files/${id}`) }
          : {}),
      };
    } else {
      payload = {
        prompt: finalPrompt,
        text: audioText,
        mode: audioMode,
        language: audioLang,
        sampleRate: audioRate,
        format: audioFormat,
        ...(upstreamAudios[0] ? { voiceId: upstreamAudios[0] } : {}),
      };
    }

    const res = await fetch("/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type,
        modelId,
        payload,
        ...(bindings ? { bindings } : {}),
        ...(references.length ? { references } : {}),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setGenError(data.error || "提交失败");
      setProgress(null);
      return;
    }
    const jid = data.job.id;
    onChange({ modelId, activeJobId: jid });
    startJobPolling(jid);
  }

  // 图反推提示词（图生文）：视觉模型看图 → 输出提示词，回填到输入框
  async function reversePrompt() {
    const imgId = (node.data.resultAssetId as string) || (node.data.assetId as string);
    if (!imgId) {
      setGenError("请先生成或导入图片");
      return;
    }
    if (!visionModelId) {
      setGenError("请选择视觉模型");
      return;
    }
    setGenError("");
    setBusyReverse(true);
    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "VISION",
          modelId: visionModelId,
          payload: {
            prompt: "请详细描述这张图片的内容，并生成一段可直接用于 AI 生图的高质量提示词。只输出提示词本身，不要解释、不要寒暄。",
            imageUrl: `${window.location.origin}/api/files/${imgId}`,
            maxTokens: 1024,
          },
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "提交失败");
      const job = await pollJob(d.job.id, { timeoutMs: 10 * 60 * 1000 });
      const text = (job.result?.text ?? "").replace(/\n\n（本内容由 AI 生成）\s*$/, "");
      if (text) {
        setPrompt(text);
        onChange({ prompt: text, reversedPrompt: text });
      }
    } catch (e) {
      setGenError(e instanceof Error ? e.message : "反推失败");
    } finally {
      setBusyReverse(false);
    }
  }

  function appendResult(patch: { assetId?: string; text?: string }) {
    if (!patch.assetId && !patch.text) return;
    const item: NodeResult = {
      id: randomUUID(),
      ...(patch.assetId ? { assetId: patch.assetId } : {}),
      ...(patch.text ? { text: patch.text } : {}),
      createdAt: Date.now(),
    };
    const next = [...results, item];
    setResults(next);
    onChange({
      results: next,
      ...(patch.assetId ? { resultAssetId: patch.assetId } : {}),
      ...(patch.text ? { resultText: patch.text } : {}),
    });
  }

  function setCurrent(r: NodeResult) {
    onChange({
      resultAssetId: r.assetId ?? null,
      resultText: r.text ?? null,
    });
  }

  function removeResult(r: NodeResult) {
    const next = results.filter((x) => x.id !== r.id);
    setResults(next);
    onChange({ results: next });
    const isCurrent =
      (r.assetId && r.assetId === node.data.resultAssetId) ||
      (r.text && r.text === node.data.resultText);
    if (isCurrent) {
      const last = next[next.length - 1];
      if (last) setCurrent(last);
      else onChange({ resultAssetId: null, resultText: null });
    }
  }

  function modifyFrom(r: NodeResult) {
    setCurrent(r);
    if (capability === "text" && r.text) {
      setPrompt(r.text);
      onChange({ prompt: r.text });
    } else if (capability === "image" && r.assetId) {
      // 图生图：以该结果为参考图，下次生成时作为参考
      setModifyBaseId(r.assetId);
    }
  }

  function handlePromptChange(v: string, cursor?: number) {
    setPrompt(v);
    onChange({ prompt: v });
    if (typeof cursor === "number") mentionCursorRef.current = cursor;
    // 同步引用：按「@名字」精确匹配（边界检查，避免 @张三 误匹配 @张三丰）
    const still = refs.filter((r) => {
      const i = v.indexOf(`@${r.name}`);
      if (i < 0) return false;
      const next = v[i + 1 + r.name.length];
      return !next || !/[\w\u4e00-\u9fa5]/.test(next);
    });
    if (still.length !== refs.length) {
      setRefs(still);
      onChange({ refs: still });
    }
    const idx = v.lastIndexOf("@");
    if (idx >= 0 && idx === v.length - 1) {
      mentionAtRef.current = idx;
      setShowMention(true);
      setMentionFilter("");
      scheduleFetchMentions("");
    } else if (idx >= 0) {
      const token = (v.slice(idx + 1).match(/^[^\s@]*/) ?? [""])[0];
      if (token) {
        mentionAtRef.current = idx;
        setShowMention(true);
        setMentionFilter(token);
        scheduleFetchMentions(token);
      } else {
        setShowMention(false);
      }
    } else {
      setShowMention(false);
    }
  }

  function scheduleFetchMentions(q: string) {
    if (mentionDebounceRef.current) clearTimeout(mentionDebounceRef.current);
    mentionDebounceRef.current = setTimeout(() => {
      void fetchMentions(q);
    }, 200);
  }

  async function fetchMentions(q: string) {
    const [assetsRes, cardsRes] = await Promise.all([
      fetch(`/api/assets?search=${encodeURIComponent(q)}`),
      fetch("/api/cards"),
    ]);
    const assets = await assetsRes.json().catch(() => ({ assets: [] }));
    const cards = await cardsRes.json().catch(() => ({ cards: [] }));
    const curType = node.data.type as NodeType;
    const kw = q.toLowerCase();
    // 仅列出能连到当前节点的其它节点（避免产生死引用）
    const nodeMentions = nodes
      .filter((n) => n.id !== node.id)
      .filter((n) => !!defaultTargetPort(n.data.type as NodeType, curType))
      .map((n) => ({
        id: n.id,
        name: (n.data.label as string) || NODE_TYPE_LABELS[n.data.type],
        kind: n.data.type,
        type: "node" as const,
      }));
    const matchedCards = (cards.cards ?? []).filter(
      (c: any) => !kw || String(c.name ?? "").toLowerCase().includes(kw),
    );
    setMentions([
      ...nodeMentions,
      ...(assets.assets ?? []).map((a: any) => ({ id: a.id, name: a.name, kind: a.kind, type: "asset" as const })),
      ...matchedCards.map((c: any) => ({ id: c.id, name: c.name, kind: c.type, type: "card" as const })),
    ]);
  }

  function insertMention(item: RefItem) {
    const at = mentionAtRef.current >= 0 ? mentionAtRef.current : prompt.lastIndexOf("@");
    const before = at >= 0 ? prompt.slice(0, at) : prompt;
    const after = at >= 0 ? prompt.slice(at + 1) : "";
    // 保留 @ 之后、光标之后的尾部文本（支持在提示词中间插入）
    const cursor = mentionCursorRef.current >= 0 ? mentionCursorRef.current : prompt.length;
    const filterLen = Math.max(0, cursor - at - 1);
    const tail = after.slice(filterLen);
    const next = before + `@${item.name}` + tail;
    setPrompt(next);
    onChange({ prompt: next });
    setShowMention(false);
    // 记录引用（按 ID），生成时随请求发送
    if (!refs.some((r) => r.id === item.id)) {
      const nextRefs = [...refs, item];
      setRefs(nextRefs);
      onChange({ refs: nextRefs });
    }
    // @ 引用节点：自动连一条带类型默认口的实线
    if (item.type === "node") onConnectRef(item.id);
  }

  const cost = estimate();

  // 文本节点：直连的图片上游数量（用于「看图」提示）
  const textUpstreamImageCount =
    capability === "text" ? collectDirectUpstream(node.id, nodes, edges).imageIds.length : 0;

  function openResultPreview(r: NodeResult) {
    if (r.text != null) setPreview({ kind: "text", text: r.text });
    else if (r.assetId) setPreview({ kind: capability ?? "image", assetId: r.assetId });
  }

  async function saveToAssets(r: NodeResult) {
    if (!r.assetId) return;
    try {
      const res = await fetch(`/api/assets/${r.assetId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hidden: false }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "保存失败");
      setSavedAssets((s) => ({ ...s, [r.assetId!]: true }));
      setSaveMsg("已保存到资产库");
      setTimeout(() => setSaveMsg(""), 2000);
    } catch (e) {
      setGenError(e instanceof Error ? e.message : "保存失败");
    }
  }

  return (
    <div
      className={`absolute z-10 w-[600px] rounded-xl border border-ink-200 bg-white p-4 shadow-soft ${
        position ? "max-h-[calc(100vh-32px)] overflow-y-auto" : "bottom-4 left-1/2 -translate-x-1/2"
      }`}
      style={position ? { left: position.left, top: position.top } : undefined}
    >
      <div className="mb-2 flex items-center justify-between">
        <span className="text-sm font-medium text-ink-800">
          {NODE_TYPE_LABELS[type]}节点
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setZoomPrompt(true)}
            className="rounded p-1 text-ink-400 transition hover:bg-ink-50 hover:text-brand"
            title="放大输入框"
          >
            <Maximize2 className="h-4 w-4" />
          </button>
          <button
            onClick={onDelete}
            className="rounded p-1 text-ink-400 transition hover:bg-red-50 hover:text-red-600"
            title="删除节点"
          >
            <Trash2 className="h-4 w-4" />
          </button>
          <button onClick={onClose} className="text-ink-400 hover:text-ink-700">
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <input
        value={label}
        onChange={(e) => {
          setLabel(e.target.value);
          onChange({ label: e.target.value });
        }}
        placeholder="节点名称"
        className="mb-2 w-full rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm outline-none focus:border-brand"
      />

      {capability === "text" && (
        <div className="mb-2">
          <div className="mb-1.5 text-xs text-ink-500">选择生成模式</div>
          <div className="flex flex-wrap gap-1.5">
            {TEXT_MODES.map((m) => (
              <button
                key={m.value}
                onClick={() => {
                  setTextMode(m.value);
                  onChange({ textMode: m.value });
                }}
                className={`rounded-full px-3 py-1 text-xs transition ${
                  textMode === m.value
                    ? "bg-brand text-white"
                    : "bg-ink-100 text-ink-600 hover:bg-ink-200"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {!(capability === "text" && !textMode) && (
        <>
        <div className="relative" ref={mentionAnchorRef}>
          <MentionTextarea
            value={prompt}
            onChange={handlePromptChange}
            refs={refs}
            placeholder="输入提示词，输入 @ 引用素材或卡"
            rows={3}
            outerClassName="w-full"
            textAreaClassName="resize-y"
          />
        </div>
        {showMention && mentionPos && typeof document !== "undefined" &&
          createPortal(
            <div
              ref={mentionListRef}
              className="max-h-48 overflow-y-auto rounded-lg border border-ink-200 bg-white p-1 shadow-soft"
              style={{
                position: "fixed",
                left: mentionPos.left,
                top: mentionPos.top + 4,
                width: mentionPos.width,
                zIndex: 9999,
              }}
            >
              {mentions.length === 0 ? (
                <div className="px-3 py-2 text-xs text-ink-400">无匹配素材</div>
              ) : (
                mentions.map((m) => (
                  <button
                    key={m.type + m.id}
                    onClick={() => insertMention(m)}
                    className="flex w-full items-center justify-between rounded px-3 py-1.5 text-left text-sm hover:bg-ink-50"
                  >
                    <span className="truncate">{m.name}</span>
                    <span className="ml-2 shrink-0 text-[10px] text-ink-400">
                      {m.type === "asset" ? m.kind : "卡"}
                    </span>
                  </button>
                ))
              )}
            </div>,
            document.body,
          )
        }
        </>
      )}

      {/* 结果历史（版本化） */}
      {results.length > 0 && (
        <div className="mt-2 rounded-lg border border-ink-200 p-2">
          <div className="mb-1.5 text-xs font-medium text-ink-500">结果历史（{results.length}）</div>
          <div className="max-h-52 space-y-1.5 overflow-y-auto">
            {[...results].reverse().map((r) => {
              const isCurrent =
                (r.assetId && r.assetId === node.data.resultAssetId) ||
                (r.text && r.text === node.data.resultText);
              return (
                <div
                  key={r.id}
                  className={`flex items-center gap-2 rounded-lg border p-1.5 ${
                    isCurrent ? "border-brand bg-brand-50/40" : "border-ink-100"
                  }`}
                >
                  {r.assetId ? (
                    <button
                      onClick={() => openResultPreview(r)}
                      className="h-9 w-9 shrink-0 overflow-hidden rounded object-cover"
                      title="放大查看"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`/api/files/${r.assetId}`} alt="" className="h-9 w-9 object-cover" />
                    </button>
                  ) : (
                    <button
                      onClick={() => openResultPreview(r)}
                      className="line-clamp-2 flex-1 text-left text-xs text-ink-600 hover:text-brand"
                      title="放大查看"
                    >
                      {r.text?.slice(0, 60) || "（空）"}
                    </button>
                  )}
                  <span className="shrink-0 text-[9px] text-ink-400">{new Date(r.createdAt).toLocaleTimeString()}</span>
                  <div className="flex shrink-0 flex-col gap-0.5">
                    {!isCurrent && (
                      <button
                        onClick={() => setCurrent(r)}
                        className="rounded px-1.5 py-0.5 text-left text-[10px] text-brand-600 hover:bg-brand-50"
                      >
                        设为当前
                      </button>
                    )}
                    {r.assetId && (savedAssets[r.assetId] ? (
                      <span className="px-1.5 py-0.5 text-left text-[10px] text-emerald-600">已保存</span>
                    ) : (
                      <button
                        onClick={() => saveToAssets(r)}
                        className="rounded px-1.5 py-0.5 text-left text-[10px] text-emerald-600 hover:bg-emerald-50"
                      >
                        保存到资产
                      </button>
                    ))}
                    <button
                      onClick={() => modifyFrom(r)}
                      className="rounded px-1.5 py-0.5 text-left text-[10px] text-ink-500 hover:bg-ink-50"
                    >
                      以此修改
                    </button>
                    <button
                      onClick={() => removeResult(r)}
                      className="rounded px-1.5 py-0.5 text-left text-[10px] text-red-500 hover:bg-red-50"
                    >
                      删除
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 文本生成结果 */}
      {capability === "text" && typeof node.data.resultText === "string" && node.data.resultText.length > 0 && (
        <div className="mt-2 rounded-lg border border-sky-100 bg-sky-50 p-2">
          <div className="mb-1 flex items-center justify-between">
            <span className="text-xs font-medium text-sky-700">生成结果</span>
            <button
              onClick={() => setPreview({ kind: "text", text: node.data.resultText as string })}
              className="text-[10px] text-sky-600 hover:underline"
            >
              放大
            </button>
          </div>
          <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words text-xs leading-relaxed text-ink-700">
            {node.data.resultText}
          </pre>
        </div>
      )}

      {/* 高级选项 */}
      {capability === "image" && (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Field label="比例">
            <select
              value={imgRatio}
              onChange={(e) => setImgRatio(e.target.value)}
              className="w-full rounded-lg border border-ink-200 bg-ink-50 px-2 py-2 text-sm outline-none"
            >
              {Object.keys(IMG_DIMS).map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </Field>
          <Field label="数量">
            <select
              value={imgCount}
              onChange={(e) => setImgCount(parseInt(e.target.value))}
              className="w-full rounded-lg border border-ink-200 bg-ink-50 px-2 py-2 text-sm outline-none"
            >
              {[1, 2, 4].map((n) => (
                <option key={n} value={n}>
                  {n} 张
                </option>
              ))}
            </select>
          </Field>
          <Field label="画质">
            <select
              value={imgQuality}
              onChange={(e) => setImgQuality(e.target.value as ImageQuality)}
              className="w-full rounded-lg border border-ink-200 bg-ink-50 px-2 py-2 text-sm outline-none"
            >
              {IMAGE_QUALITIES.map((q) => (
                <option key={q.value} value={q.value}>
                  {q.label}
                </option>
              ))}
            </select>
          </Field>
        </div>
      )}

      {capability === "video" && (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Field label="比例">
            <select
              value={videoRatio}
              onChange={(e) => setVideoRatio(e.target.value)}
              className="w-full rounded-lg border border-ink-200 bg-ink-50 px-2 py-2 text-sm outline-none"
            >
              {Object.keys(VIDEO_DIMS).map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </Field>
          <Field label="清晰度">
            <select
              value={videoRes}
              onChange={(e) => setVideoRes(e.target.value as "480p" | "720p" | "1080p")}
              className="w-full rounded-lg border border-ink-200 bg-ink-50 px-2 py-2 text-sm outline-none"
            >
              {allowedVideoResolutions.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </Field>
          <Field label="时长">
            <select
              value={videoDurCustom ? "custom" : videoDur}
              onChange={(e) => {
                if (e.target.value === "custom") {
                  setVideoDurCustom(true);
                } else {
                  setVideoDurCustom(false);
                  applyVideoDur(parseInt(e.target.value, 10));
                }
              }}
              className="w-full rounded-lg border border-ink-200 bg-ink-50 px-2 py-2 text-sm outline-none"
            >
              {[5, 10, 15].map((s) => (
                <option key={s} value={s}>
                  {s} 秒
                </option>
              ))}
              <option value="custom">自定义…</option>
            </select>
            {videoDurCustom && (
              <input
                type="number"
                min={1}
                max={15}
                value={videoDur}
                onChange={(e) => {
                  const raw = e.target.value;
                  const n = parseInt(raw, 10);
                  if (raw === "" || Number.isNaN(n)) {
                    setVideoDur(1);
                  } else {
                    applyVideoDur(n);
                  }
                }}
                className="mt-1 w-full rounded-lg border border-ink-200 bg-ink-50 px-2 py-2 text-sm outline-none"
              />
            )}
          </Field>
          <Field label="运镜">
            <select
              value={videoCamera}
              onChange={(e) => setVideoCamera(e.target.value)}
              className="w-full rounded-lg border border-ink-200 bg-ink-50 px-2 py-2 text-sm outline-none"
            >
              <option value="">（不指定）</option>
              {CAMERA_MOVES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>
          <div className="col-span-2 rounded-lg border border-ink-100 bg-ink-50 px-3 py-2 text-xs text-ink-500">
            <span className="font-medium text-ink-600">当前模式：</span>
            {({ text: "文生视频", first: "首帧（图生视频）", last: "首尾帧", reference: "全模态参考" } as const)[
              resolveVideoReferences(node, nodes, edges).mode
            ]}
            <div className="mt-1 text-[10px] text-ink-400">
              首尾帧请在提示词里写「首帧：@图片1」「尾帧：@图片2」；其余图片/视频/音频作为参考素材。
            </div>
            {(() => {
              const vr = resolveVideoReferences(node, nodes, edges);
              const unsupported: string[] = [];
              if (vr.refVideoIds.length && selectedModel && !selectedModel.supportsReferenceVideo) unsupported.push("参考视频");
              if (vr.refAudioIds.length && selectedModel && !selectedModel.supportsReferenceAudio) unsupported.push("参考音频");
              return unsupported.length ? (
                <div className="mt-1.5 rounded bg-red-50 px-2 py-1 text-[10px] text-red-600">
                  当前模型不支持{unsupported.join("、")}，请更换模型或移除对应素材
                </div>
              ) : null;
            })()}
          </div>
        </div>
      )}

      {capability === "audio" && (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Field label="模式">
            <select
              value={audioMode}
              onChange={(e) => setAudioMode(e.target.value as "tts" | "voice" | "music")}
              className="w-full rounded-lg border border-ink-200 bg-ink-50 px-2 py-2 text-sm outline-none"
            >
              <option value="tts">配音旁白</option>
              <option value="music">音乐配乐</option>
              <option value="voice">音色生成</option>
            </select>
          </Field>
          <Field label="语言">
            <select
              value={audioLang}
              onChange={(e) => setAudioLang(e.target.value)}
              className="w-full rounded-lg border border-ink-200 bg-ink-50 px-2 py-2 text-sm outline-none"
            >
              {AUDIO_LANGS.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="采样率">
            <select
              value={audioRate}
              onChange={(e) => setAudioRate(parseInt(e.target.value))}
              className="w-full rounded-lg border border-ink-200 bg-ink-50 px-2 py-2 text-sm outline-none"
            >
              {SAMPLE_RATES.map((r) => (
                <option key={r} value={r}>
                  {r / 1000}k
                </option>
              ))}
            </select>
          </Field>
          <Field label="格式">
            <select
              value={audioFormat}
              onChange={(e) => setAudioFormat(e.target.value as "wav" | "mp3" | "ogg_opus")}
              className="w-full rounded-lg border border-ink-200 bg-ink-50 px-2 py-2 text-sm outline-none"
            >
              <option value="mp3">mp3</option>
              <option value="wav">wav</option>
              <option value="ogg_opus">ogg_opus</option>
            </select>
          </Field>
        </div>
      )}

      {capability === "image" && (node.data.resultAssetId || node.data.assetId) && (
        <div className="mt-2 rounded-lg border border-violet-100 p-2">
          <div className="mb-1.5 text-xs font-medium text-violet-600">图反推提示词（图生文）</div>
          <div className="flex items-center gap-2">
            <select
              value={visionModelId}
              onChange={(e) => setVisionModelId(e.target.value)}
              className="flex-1 rounded-lg border border-ink-200 bg-ink-50 px-2 py-2 text-sm outline-none"
            >
              <option value="">选择视觉模型…</option>
              {visionModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                  {m.mock ? "（测试）" : ""}
                </option>
              ))}
            </select>
            <button
              onClick={reversePrompt}
              disabled={busyReverse || !visionModelId}
              className="shrink-0 rounded-lg border border-violet-200 px-3 py-2 text-sm text-violet-600 transition hover:bg-violet-50 disabled:opacity-50"
            >
              {busyReverse ? "反推中…" : "反推提示词"}
            </button>
          </div>
        </div>
      )}

      {(capability === "image" || capability === "video") && (
        <div className="mt-2 rounded-lg border border-ink-200 p-2">
          <div className="mb-1.5 text-xs font-medium text-ink-500">绑定（一致性）</div>
          <BindMulti
            label="角色"
            items={cards.ROLE ?? []}
            selected={bindRole}
            onToggle={(id) =>
              setBindRole((t) => (t.includes(id) ? t.filter((x) => x !== id) : [...t, id]))
            }
          />
          <BindMulti
            label="场景"
            items={cards.SCENE ?? []}
            selected={bindScene}
            onToggle={(id) =>
              setBindScene((t) => (t.includes(id) ? t.filter((x) => x !== id) : [...t, id]))
            }
          />
          <BindMulti
            label="物品"
            items={cards.ITEM ?? []}
            selected={bindItem}
            onToggle={(id) =>
              setBindItem((t) => (t.includes(id) ? t.filter((x) => x !== id) : [...t, id]))
            }
          />
          <BindSingle label="风格" items={cards.STYLE ?? []} value={bindStyle} onChange={setBindStyle} />
        </div>
      )}

      {capability && (capability !== "text" || textMode) && (
        <div className="mt-2 flex items-center gap-2">
          <select
            value={modelId}
            onChange={(e) => setModelId(e.target.value)}
            className="flex-1 rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm outline-none focus:border-brand"
          >
            <option value="">选择模型…</option>
            {availableModels.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
                {m.mock ? "（测试）" : ""} · {m.strong}
              </option>
            ))}
          </select>
          <button
            onClick={() => generate()}
            disabled={progress !== null}
            className="flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-600 disabled:opacity-50"
          >
            <Wand2 className="h-4 w-4" />
            {progress !== null ? (jobStatus === "QUEUED" ? "排队中…" : `${progress}%`) : "生成"}
          </button>
        </div>
      )}

      {capability === "text" && textUpstreamImageCount > 0 && selectedModel && !selectedModel.supportsVision && (
        <div className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">
          已连接 {textUpstreamImageCount} 张图片，但当前模型不支持看图，请更换支持视觉的模型或移除图片连线。
        </div>
      )}
      {capability === "text" && textUpstreamImageCount > 0 && selectedModel?.supportsVision && (
        <div className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
          生成时将把 {textUpstreamImageCount} 张图片随提示词一起发送给模型。
        </div>
      )}

      {capability && modelId && (
        <p className="mt-1.5 text-[11px] text-ink-400">
          本次预计消耗 ￥{(cost / 100).toFixed(2)}（成功才扣费，失败自动返还）
        </p>
      )}

      {corrections.length > 0 && (
        <div className="mt-2 rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-700">
          已按选项纠正：{corrections.join("；")}
        </div>
      )}
      {genError && (
        <div className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{genError}</div>
      )}
      {saveMsg && (
        <div className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700">{saveMsg}</div>
      )}
      {progress !== null && (
        <div className="mt-2">
          <div className="mb-1 flex items-center justify-between text-[11px] text-ink-400">
            <span>{jobStatus === "QUEUED" ? "排队中…" : `生成中 ${progress}%`}</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-ink-100">
            {jobStatus === "QUEUED" ? (
              <div className="h-full w-1/3 animate-pulse rounded-full bg-brand" />
            ) : (
              <div className="h-full bg-brand transition-all duration-300" style={{ width: `${progress}%` }} />
            )}
          </div>
        </div>
      )}
      {queuedHint && (
        <div className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-700">
          任务排队超过 10 秒仍未开始处理：生成服务（worker）可能没有启动。
          请在项目目录另开一个终端运行 <code className="rounded bg-amber-100 px-1">pnpm worker</code>，
          队列里的任务会自动开始处理。
        </div>
      )}

      {conflictDialog && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-soft">
            <div className="mb-2 text-sm font-medium text-ink-800">首尾帧与参考素材冲突</div>
            <p className="mb-4 text-xs leading-relaxed text-ink-500">
              Seedance 2.0 的首尾帧模式和全模态参考模式不能同时使用。请选择本次生成使用哪种模式：
            </p>
            <div className="flex flex-col gap-2">
              <button
                onClick={conflictDialog.onFirst}
                className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-600"
              >
                使用首尾帧模式（忽略参考图/视频/音频）
              </button>
              <button
                onClick={conflictDialog.onReference}
                className="rounded-lg border border-ink-200 px-4 py-2 text-sm text-ink-700 transition hover:bg-ink-50"
              >
                使用全模态参考模式（忽略首尾帧指令）
              </button>
            </div>
          </div>
        </div>
      )}

      {durLimitMsg && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-soft">
            <div className="mb-2 text-sm font-medium text-ink-800">时长超出模型上限</div>
            <p className="mb-4 text-xs leading-relaxed text-ink-500">{durLimitMsg}</p>
            <div className="flex justify-end">
              <button
                onClick={() => setDurLimitMsg(null)}
                className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-600"
              >
                知道了
              </button>
            </div>
          </div>
        </div>
      )}

      {zoomPrompt && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setZoomPrompt(false)}
        >
          <div
            className="flex h-[80vh] w-full max-w-3xl flex-col rounded-2xl bg-white p-4 shadow-soft"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-medium text-ink-800">编辑提示词</span>
              <button onClick={() => setZoomPrompt(false)} className="text-ink-400 hover:text-ink-700">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="relative flex-1" ref={zoomAnchorRef}>
              <MentionTextarea
                value={prompt}
                onChange={handlePromptChange}
                refs={refs}
                placeholder="输入提示词，输入 @ 引用素材或卡"
                outerClassName="h-full"
                textAreaClassName="h-full resize-none"
              />
            </div>
          </div>
        </div>
      )}

      {preview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setPreview(null)}
        >
          <div
            className="relative flex max-h-[90vh] max-w-[90vw] items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setPreview(null)}
              className="absolute -top-10 right-0 text-white/80 hover:text-white"
              title="关闭"
            >
              <X className="h-6 w-6" />
            </button>
            {preview.kind === "image" && preview.assetId && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/api/files/${preview.assetId}`}
                alt=""
                className="max-h-[85vh] max-w-[85vw] rounded-lg object-contain"
              />
            )}
            {preview.kind === "video" && preview.assetId && (
              // eslint-disable-next-line jsx-a11y/media-has-caption
              <video src={`/api/files/${preview.assetId}`} controls autoPlay className="max-h-[85vh] max-w-[85vw] rounded-lg" />
            )}
            {preview.kind === "audio" && preview.assetId && (
              <div className="rounded-2xl bg-white p-6">
                {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
                <audio src={`/api/files/${preview.assetId}`} controls autoPlay className="w-[420px]" />
              </div>
            )}
            {preview.kind === "text" && (
              <div className="max-h-[85vh] w-[560px] overflow-y-auto rounded-2xl bg-white p-6">
                <pre className="whitespace-pre-wrap break-words text-sm leading-relaxed text-ink-700">
                  {preview.text}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function renderHighlight(value: string, refs: RefItem[]): React.ReactNode[] {
  const names = [...new Set(refs.map((r) => r.name).filter(Boolean))].sort((a, b) => b.length - a.length);
  const out: React.ReactNode[] = [];
  let i = 0;
  let key = 0;
  while (i < value.length) {
    let best = -1;
    let bestName = "";
    for (const name of names) {
      const j = value.indexOf(`@${name}`, i);
      if (j < 0) continue;
      const next = value[j + 1 + name.length];
      if (next && /[\w\u4e00-\u9fa5]/.test(next)) continue;
      if (best < 0 || j < best) {
        best = j;
        bestName = name;
      }
    }
    if (best < 0) {
      out.push(<span key={key++}>{value.slice(i)}</span>);
      break;
    }
    if (best > i) out.push(<span key={key++}>{value.slice(i, best)}</span>);
    out.push(
      <span key={key++} className="text-sky-500">
        {`@${bestName}`}
      </span>,
    );
    i = best + 1 + bestName.length;
  }
  return out;
}

// 透明 textarea + 高亮层：@ 引用变色，底层仍保存纯文本。
function MentionTextarea({
  value,
  onChange,
  refs,
  placeholder,
  rows,
  outerClassName,
  textAreaClassName,
}: {
  value: string;
  onChange: (v: string, cursor?: number) => void;
  refs: RefItem[];
  placeholder?: string;
  rows?: number;
  outerClassName?: string;
  textAreaClassName?: string;
}) {
  const [scroll, setScroll] = useState({ top: 0, left: 0 });
  const highlighted = useMemo(() => renderHighlight(value, refs), [value, refs]);

  return (
    <div className={`relative ${outerClassName ?? ""}`}>
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden rounded-lg">
        <div
          className="whitespace-pre-wrap break-words rounded-lg border border-transparent bg-ink-50 px-3 py-2 text-sm"
          style={{ transform: `translate(${-scroll.left}px, ${-scroll.top}px)` }}
        >
          {highlighted}
        </div>
      </div>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value, e.target.selectionStart ?? undefined)}
        onScroll={(e) => setScroll({ top: e.currentTarget.scrollTop, left: e.currentTarget.scrollLeft })}
        placeholder={placeholder}
        rows={rows}
        className={`relative w-full whitespace-pre-wrap break-words rounded-lg border border-ink-200 bg-transparent px-3 py-2 text-sm text-transparent caret-white outline-none focus:border-brand ${
          textAreaClassName ?? ""
        }`}
      />
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1 text-xs text-ink-500">{label}</div>
      {children}
    </div>
  );
}

function BindMulti({
  label,
  items,
  selected,
  onToggle,
}: {
  label: string;
  items: { id: string; name: string }[];
  selected: string[];
  onToggle: (id: string) => void;
}) {
  if (!items.length) return null;
  return (
    <div className="mb-1 flex items-start gap-1.5">
      <span className="w-8 shrink-0 pt-1 text-xs text-ink-400">{label}</span>
      <div className="flex flex-wrap gap-1">
        {items.map((c) => (
          <button
            key={c.id}
            onClick={() => onToggle(c.id)}
            className={`rounded-full px-2 py-0.5 text-xs transition ${
              selected.includes(c.id)
                ? "bg-brand text-white"
                : "bg-ink-100 text-ink-600 hover:bg-ink-200"
            }`}
          >
            {c.name}
          </button>
        ))}
      </div>
    </div>
  );
}

function BindSingle({
  label,
  items,
  value,
  onChange,
}: {
  label: string;
  items: { id: string; name: string }[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="w-8 shrink-0 text-xs text-ink-400">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="flex-1 rounded border border-ink-200 bg-ink-50 px-2 py-1 text-xs"
      >
        <option value="">（不指定）</option>
        {items.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </div>
  );
}
