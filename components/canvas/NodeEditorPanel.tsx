"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { X, Wand2, Trash2 } from "lucide-react";
import type { CanvasRFNode } from "@/lib/canvasTypes";
import { NODE_TYPE_LABELS, type NodeType } from "@/lib/nodeTypes";

type RefItem = { id: string; name: string; kind: string; type: "asset" | "card" };

type Model = {
  id: string;
  name: string;
  vendor: string;
  capability: string;
  strong: string;
  maxVideoSeconds?: number;
  videoResolutions?: string[];
  mock?: boolean;
  pricing: Record<string, Record<string, number> | undefined>;
};

const CAPABILITY_OF: Partial<Record<NodeType, string>> = {
  TEXT: "text",
  IMAGE: "image",
  VIDEO: "video",
  AUDIO: "audio",
};

const IMG_DIMS: Record<string, { width: number; height: number }> = {
  "1:1": { width: 1024, height: 1024 },
  "16:9": { width: 1280, height: 720 },
  "9:16": { width: 720, height: 1280 },
  "4:3": { width: 1024, height: 768 },
  "3:4": { width: 768, height: 1024 },
};

const VIDEO_DIMS: Record<string, { width: number; height: number }> = {
  "16:9": { width: 1280, height: 720 },
  "9:16": { width: 720, height: 1280 },
  "1:1": { width: 720, height: 720 },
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

async function pollJob(jobId: string) {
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

export function NodeEditorPanel({
  node,
  onClose,
  onChange,
  onSpawn,
  onDelete,
}: {
  node: CanvasRFNode;
  onClose: () => void;
  onChange: (patch: Record<string, unknown>) => void;
  onSpawn: (type: NodeType, data: Record<string, unknown>, pos?: { x: number; y: number }) => void;
  onDelete: () => void;
}) {
  const type = node.data.type;
  const capability = CAPABILITY_OF[type];

  const [label, setLabel] = useState<string>((node.data.label as string) ?? "");
  const [prompt, setPrompt] = useState<string>((node.data.prompt as string) ?? "");
  const [refs, setRefs] = useState<RefItem[]>((node.data.refs as RefItem[]) ?? []);
  const [models, setModels] = useState<Model[]>([]);
  const [modelId, setModelId] = useState<string>((node.data.modelId as string) ?? "");
  const [jobId, setJobId] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [genError, setGenError] = useState("");
  const [queuedHint, setQueuedHint] = useState(false);
  const [showMention, setShowMention] = useState(false);
  const [mentions, setMentions] = useState<RefItem[]>([]);
  const [mentionFilter, setMentionFilter] = useState("");
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // 高级选项
  const [imgRatio, setImgRatio] = useState("1:1");
  const [imgCount, setImgCount] = useState(1);
  const [videoRatio, setVideoRatio] = useState("16:9");
  const [videoRes, setVideoRes] = useState<"480p" | "720p" | "1080p">("720p");
  const [videoDur, setVideoDur] = useState(5);
  const [videoCamera, setVideoCamera] = useState("");
  const [audioMode, setAudioMode] = useState<"tts" | "voice" | "music">("tts");
  const [audioLang, setAudioLang] = useState("中文");
  const [audioRate, setAudioRate] = useState(16000);
  const [audioFormat, setAudioFormat] = useState<"wav" | "mp3" | "ogg_opus">("mp3");

  // 一致性绑定（图片/视频）
  const [cards, setCards] = useState<Record<string, { id: string; name: string }[]>>({});
  const [bindRole, setBindRole] = useState<string[]>([]);
  const [bindScene, setBindScene] = useState<string[]>([]);
  const [bindItem, setBindItem] = useState<string[]>([]);
  const [bindStyle, setBindStyle] = useState("");
  // 视频首帧/尾帧（图生视频）
  const [imageAssets, setImageAssets] = useState<{ id: string; name: string }[]>([]);
  const [firstFrameId, setFirstFrameId] = useState("");
  const [lastFrameId, setLastFrameId] = useState("");

  useEffect(() => {
    setLabel((node.data.label as string) ?? "");
    setPrompt((node.data.prompt as string) ?? "");
    setModelId((node.data.modelId as string) ?? "");
  }, [node.id]); // eslint-disable-line react-hooks/exhaustive-deps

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

  useEffect(() => {
    if (capability === "video") {
      fetch("/api/assets?kind=IMAGE")
        .then((r) => r.json())
        .then((d) => setImageAssets(d.assets ?? []));
    }
  }, [capability]);

  const availableModels = models.filter((m) => m.capability === capability);
  const selectedModel = availableModels.find((m) => m.id === modelId);
  const allowedVideoResolutions: string[] = selectedModel?.videoResolutions ?? [
    "480p",
    "720p",
    "1080p",
  ];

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

  async function generate() {
    if (!modelId) {
      setGenError("请先选择模型");
      return;
    }
    setGenError("");
    setProgress(0);

    const bindings =
      capability === "image" || capability === "video"
        ? { roleCardIds: bindRole, sceneCardIds: bindScene, itemCardIds: bindItem, styleCardId: bindStyle || undefined }
        : undefined;
    const references = refs.map((r) => ({ id: r.id, kind: r.type }));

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
              payload: { prompt, count: 1, width: d.width, height: d.height },
              ...(bindings ? { bindings } : {}),
              ...(references.length ? { references } : {}),
            }),
          });
          const dd = await res.json();
          if (!res.ok) throw new Error(dd.error || "提交失败");
          onChange({ activeJobId: dd.job.id });
          const job = await pollJob(dd.job.id);
          const assetId = job.result?.assetId;
          if (i === 0) {
            onChange({ modelId, resultAssetId: assetId });
          } else {
            onSpawn(
              "IMAGE",
              { type: "IMAGE", label: NODE_TYPE_LABELS["IMAGE"], resultAssetId: assetId },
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
      payload = { prompt, maxTokens: 1024 };
    } else if (capability === "image") {
      const d = IMG_DIMS[imgRatio] ?? IMG_DIMS["1:1"];
      payload = { prompt, count: imgCount, width: d.width, height: d.height };
    } else if (capability === "video") {
      const d = VIDEO_DIMS[videoRatio] ?? VIDEO_DIMS["16:9"];
      const cameraPrompt = videoCamera ? `${prompt}\n运镜：${videoCamera}` : prompt;
      payload = {
        prompt: cameraPrompt,
        seconds: videoDur,
        ratio: videoRatio,
        resolution: videoRes,
        camera: videoCamera || undefined,
        width: d.width,
        height: d.height,
        ...(firstFrameId ? { firstFrameUrl: `${window.location.origin}/api/files/${firstFrameId}` } : {}),
        ...(lastFrameId ? { lastFrameUrl: `${window.location.origin}/api/files/${lastFrameId}` } : {}),
      };
    } else {
      payload = {
        prompt,
        text: prompt,
        mode: audioMode,
        language: audioLang,
        sampleRate: audioRate,
        format: audioFormat,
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
    setJobId(jid);
    setQueuedHint(false);
    const startedAt = Date.now();
    pollRef.current = setInterval(async () => {
      const jr = await fetch(`/api/jobs/${jid}`);
      const jd = await jr.json();
      const job = jd.job;
      if (!job) return;
      setProgress(job.progress);
      // 排队超过 10 秒说明没有 worker 在消费队列，避免一直无声转圈
      if (job.status === "QUEUED" && Date.now() - startedAt > 10_000) setQueuedHint(true);
      if (job.status === "SUCCESS") {
        clearInterval(pollRef.current!);
        setProgress(null);
        setQueuedHint(false);
        if (job.result?.assetId) onChange({ resultAssetId: job.result.assetId });
        if (job.result?.text) onChange({ resultText: job.result.text });
        onChange({ activeJobId: null });
      } else if (job.status === "FAILED" || job.status === "CANCELLED") {
        clearInterval(pollRef.current!);
        setProgress(null);
        setQueuedHint(false);
        setGenError(job.error || "生成失败");
        onChange({ activeJobId: null });
      }
    }, 1000);
  }

  function handlePromptChange(v: string) {
    setPrompt(v);
    onChange({ prompt: v });
    // 同步引用：@名字 被删除则移除对应引用（按 ID 记录）
    const still = refs.filter((r) => v.includes(`@${r.name}`));
    if (still.length !== refs.length) {
      setRefs(still);
      onChange({ refs: still });
    }
    const idx = v.lastIndexOf("@");
    if (idx >= 0 && idx === v.length - 1) {
      setShowMention(true);
      setMentionFilter("");
      fetchMentions("");
    } else if (idx >= 0 && /^[\w\u4e00-\u9fa5]+$/.test(v.slice(idx + 1))) {
      setShowMention(true);
      setMentionFilter(v.slice(idx + 1));
      fetchMentions(v.slice(idx + 1));
    } else {
      setShowMention(false);
    }
  }

  async function fetchMentions(q: string) {
    const [assetsRes, cardsRes] = await Promise.all([
      fetch(`/api/assets?search=${encodeURIComponent(q)}`),
      fetch("/api/cards"),
    ]);
    const assets = await assetsRes.json().catch(() => ({ assets: [] }));
    const cards = await cardsRes.json().catch(() => ({ cards: [] }));
    setMentions([
      ...(assets.assets ?? []).map((a: any) => ({ id: a.id, name: a.name, kind: a.kind, type: "asset" as const })),
      ...(cards.cards ?? []).map((c: any) => ({ id: c.id, name: c.name, kind: c.type, type: "card" as const })),
    ]);
  }

  function insertMention(item: RefItem) {
    const idx = prompt.lastIndexOf("@");
    const before = idx >= 0 ? prompt.slice(0, idx) : prompt;
    const next = before + `@${item.name}`;
    setPrompt(next);
    onChange({ prompt: next });
    setShowMention(false);
    // 记录引用（按 ID），生成时随请求发送
    if (!refs.some((r) => r.id === item.id)) {
      const nextRefs = [...refs, item];
      setRefs(nextRefs);
      onChange({ refs: nextRefs });
    }
  }

  const cost = estimate();

  return (
    <div className="absolute bottom-4 left-1/2 z-10 w-[600px] -translate-x-1/2 rounded-xl border border-ink-200 bg-white p-4 shadow-soft">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-sm font-medium text-ink-800">
          {NODE_TYPE_LABELS[type]}节点
        </span>
        <div className="flex items-center gap-1">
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

      <div className="relative">
        <textarea
          value={prompt}
          onChange={(e) => handlePromptChange(e.target.value)}
          placeholder="输入提示词，输入 @ 引用素材或卡"
          rows={3}
          className="w-full resize-y rounded-lg border border-ink-200 bg-ink-50 px-3 py-2 text-sm outline-none focus:border-brand"
        />
        {showMention && (
          <div className="absolute bottom-full left-0 mb-1 max-h-48 w-full overflow-y-auto rounded-lg border border-ink-200 bg-white p-1 shadow-soft">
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
          </div>
        )}
      </div>

      {/* 文本生成结果 */}
      {capability === "text" && typeof node.data.resultText === "string" && node.data.resultText.length > 0 && (
        <div className="mt-2 rounded-lg border border-sky-100 bg-sky-50 p-2">
          <div className="mb-1 text-xs font-medium text-sky-700">生成结果</div>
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
              value={videoDur}
              onChange={(e) => setVideoDur(parseInt(e.target.value))}
              className="w-full rounded-lg border border-ink-200 bg-ink-50 px-2 py-2 text-sm outline-none"
            >
              {[5, 10].map((s) => (
                <option key={s} value={s}>
                  {s} 秒
                </option>
              ))}
            </select>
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
          <Field label="首帧（图生视频）">
            <select
              value={firstFrameId}
              onChange={(e) => setFirstFrameId(e.target.value)}
              className="w-full rounded-lg border border-ink-200 bg-ink-50 px-2 py-2 text-sm outline-none"
            >
              <option value="">（不指定）</option>
              {imageAssets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="尾帧（可选）">
            <select
              value={lastFrameId}
              onChange={(e) => setLastFrameId(e.target.value)}
              className="w-full rounded-lg border border-ink-200 bg-ink-50 px-2 py-2 text-sm outline-none"
            >
              <option value="">（不指定）</option>
              {imageAssets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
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

      {capability && (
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
            onClick={generate}
            disabled={progress !== null}
            className="flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-600 disabled:opacity-50"
          >
            <Wand2 className="h-4 w-4" />
            {progress !== null ? `${progress}%` : "生成"}
          </button>
        </div>
      )}

      {capability && modelId && (
        <p className="mt-1.5 text-[11px] text-ink-400">
          本次预计消耗 ￥{(cost / 100).toFixed(2)}（成功才扣费，失败自动返还）
        </p>
      )}

      {genError && (
        <div className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{genError}</div>
      )}
      {progress !== null && (
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-ink-100">
          <div className="h-full bg-brand transition-all" style={{ width: `${progress}%` }} />
        </div>
      )}
      {queuedHint && (
        <div className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-700">
          任务排队超过 10 秒仍未开始处理：生成服务（worker）可能没有启动。
          请在项目目录另开一个终端运行 <code className="rounded bg-amber-100 px-1">pnpm worker</code>，
          队列里的任务会自动开始处理。
        </div>
      )}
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
