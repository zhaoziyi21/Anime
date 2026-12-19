import { readFile } from "node:fs/promises";
import type {
  TextPayload,
  ImagePayload,
  VideoPayload,
  AudioPayload,
  TextResult,
  BinaryResult,
} from "./types";
import { httpJson, pollUntil, downloadBuffer, extFromMime } from "./http";
import { openaiText } from "./openai";
import { assetDataUrlNormalized } from "./assets";
import { db } from "@/lib/db";
import { absPath } from "@/lib/storage";

// 火山引擎（豆包 / Seedream / Seedance / 豆包语音），走 Ark 接口。
// 需要 VOLCENGINE_API_KEY。Ark 的 model 可为「模型名」或「推理接入点 ID(ep-xxx)」，
// 按控制台实际填写；端点/字段以 Ark 文档为准，接入时核对。

const BASE = "https://ark.cn-beijing.volces.com/api/v3";

function key(): string {
  const k = process.env.VOLCENGINE_API_KEY;
  if (!k) throw new Error("VOLCENGINE_API_KEY 未配置");
  return k;
}

const authHeaders = () => ({
  Authorization: `Bearer ${key()}`,
  "Content-Type": "application/json",
});

export async function volcengineText(
  modelId: string,
  p: TextPayload,
): Promise<TextResult> {
  return openaiText({
    baseUrl: `${BASE}/chat/completions`,
    apiKey: key(),
    model: modelId,
    payload: p,
  });
}

// 图片：Seedream 文生图（同步返回 URL）
export async function volcengineImage(
  modelId: string,
  p: ImagePayload,
): Promise<BinaryResult> {
  const data = await httpJson<{ data?: { url?: string; b64_json?: string }[] }>(
    `${BASE}/images/generations`,
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({
        model: modelId,
        prompt: p.prompt,
        size: `${p.width}x${p.height}`,
        response_format: "url",
        watermark: false,
        // 图生图 / 参考图：Seedream 通过 image 传入参考图 URL 数组
        ...(p.refImageUrls?.length ? { image: p.refImageUrls } : {}),
      }),
    },
  );
  const item = data.data?.[0];
  if (!item) throw new Error("Seedream 图片任务无结果");

  let buf: Buffer;
  let mimeType = "image/png";
  if (item.b64_json) {
    buf = Buffer.from(item.b64_json, "base64");
  } else if (item.url) {
    const dl = await downloadBuffer(item.url);
    buf = dl.data;
    mimeType = dl.mimeType || mimeType;
  } else {
    throw new Error("Seedream 图片任务无结果");
  }
  return {
    kind: "binary",
    data: buf,
    mimeType,
    ext: extFromMime(mimeType, "png"),
    usage: { images: Math.max(1, p.count || 1), width: p.width, height: p.height },
  };
}

// 视频：Seedance 文生/图生/全模态参考（异步任务）
type SeedanceContent = {
  type: "text" | "image_url" | "video_url" | "audio_url";
  text?: string;
  role?: string;
  image_url?: { url: string };
  video_url?: { url: string };
  audio_url?: { url: string };
};

async function assetBuffer(assetId: string): Promise<{ buf: Buffer; mime: string; name: string }> {
  const a = await db.asset.findUnique({ where: { id: assetId } });
  if (!a) throw new Error(`素材不存在：${assetId}`);
  const buf = await readFile(absPath(a.path));
  return { buf, mime: a.mimeType || "application/octet-stream", name: a.name };
}

// 本地图片/音频 → base64 data URL
async function assetDataUrl(assetId: string): Promise<string> {
  const { buf, mime } = await assetBuffer(assetId);
  return `data:${mime};base64,${buf.toString("base64")}`;
}

// 本地视频 → Ark Files API 上传，返回临时下载链接
async function uploadArkFile(assetId: string): Promise<string> {
  const { buf, mime, name } = await assetBuffer(assetId);
  const form = new FormData();
  form.append("purpose", "agent");
  form.append("file", new Blob([new Uint8Array(buf)], { type: mime }), name);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 120_000);
  let res: Response;
  try {
    res = await fetch(`${BASE}/files`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key()}` },
      body: form,
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  if (!res.ok) throw new Error(`参考视频上传失败 HTTP ${res.status}: ${text.slice(0, 400)}`);
  const uploaded = text ? (JSON.parse(text) as { id?: string; download_url?: string }) : {};
  if (uploaded.download_url) return uploaded.download_url;
  const id = uploaded.id;
  if (!id) throw new Error("参考视频上传未返回文件 ID");

  // 上传响应可能不含 download_url，需再查询文件详情获取临时下载链接
  const detail = await httpJson<{ download_url?: string }>(`${BASE}/files/${id}`, {
    headers: authHeaders(),
  });
  if (!detail.download_url) throw new Error("参考视频上传未返回下载链接");
  return detail.download_url;
}

// 图片输入：优先 ID（本地 → base64）；URL 支持 data: 与 /api/files/<id>；其它视为公网 URL
async function imageInput(id: string | undefined, url: string | undefined): Promise<string | null> {
  if (id) return assetDataUrlNormalized(id);
  if (!url) return null;
  if (url.startsWith("data:")) return url;
  const m = url.match(/\/api\/files\/([A-Za-z0-9_-]+)/);
  if (m) return assetDataUrlNormalized(m[1]);
  return url;
}

export async function volcengineVideo(
  modelId: string,
  p: VideoPayload,
): Promise<BinaryResult> {
  const firstId = p.firstFrameId;
  const lastId = p.lastFrameId;
  const refImages = p.refImageIds ?? [];
  const refVideos = p.refVideoIds ?? [];
  const refAudios = p.refAudioIds ?? [];
  const hasFirstLast = !!(firstId || lastId || p.firstFrameUrl || p.lastFrameUrl);
  const hasRef = refImages.length > 0 || refVideos.length > 0 || refAudios.length > 0;

  if ((lastId || p.lastFrameUrl) && !(firstId || p.firstFrameUrl)) {
    throw new Error("尾帧必须与首帧同时指定");
  }
  if (hasFirstLast && hasRef) {
    throw new Error("Seedance 2.0 首尾帧与参考素材互斥，请二选一");
  }

  const content: SeedanceContent[] = [];
  const firstFrame = await imageInput(firstId, p.firstFrameUrl);
  if (firstFrame) content.push({ type: "image_url", role: "first_frame", image_url: { url: firstFrame } });
  const lastFrame = await imageInput(lastId, p.lastFrameUrl);
  if (lastFrame) content.push({ type: "image_url", role: "last_frame", image_url: { url: lastFrame } });
  for (const id of refImages) {
    content.push({ type: "image_url", role: "reference_image", image_url: { url: await assetDataUrlNormalized(id) } });
  }
  for (const id of refVideos) {
    content.push({ type: "video_url", role: "reference_video", video_url: { url: await uploadArkFile(id) } });
  }
  for (const id of refAudios) {
    content.push({ type: "audio_url", role: "reference_audio", audio_url: { url: await assetDataUrl(id) } });
  }
  content.push({ type: "text", text: p.prompt });

  const submit = await httpJson<{ id?: string }>(`${BASE}/contents/generations/tasks`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      model: modelId,
      content,
      ...(p.seconds ? { duration: p.seconds } : {}),
      ...(p.resolution ? { resolution: p.resolution } : {}),
      ...(p.ratio ? { ratio: p.ratio } : {}),
      watermark: false,
    }),
  });
  const taskId = submit.id;
  if (!taskId) throw new Error("Seedance 视频任务提交失败");

  const url = await pollUntil<string>(async () => {
    const r = await httpJson<{
      status?: string;
      content?: { video_url?: string };
      error?: { message?: string };
    }>(`${BASE}/contents/generations/tasks/${taskId}`, { headers: authHeaders() });
    const st = (r.status || "").toLowerCase();
    if (st === "succeeded") {
      const u = r.content?.video_url;
      if (!u) return { done: true, error: "无结果 URL" };
      return { done: true, value: u };
    }
    if (st === "failed" || st === "cancelled") {
      return { done: true, error: r.error?.message || "生成失败" };
    }
    return { done: false };
  });

  const dl = await downloadBuffer(url);
  return {
    kind: "binary",
    data: dl.data,
    mimeType: dl.mimeType || "video/mp4",
    ext: extFromMime(dl.mimeType, "mp4"),
    usage: { seconds: p.seconds },
    vendorTaskId: taskId,
  };
}

// 音频：豆包语音合成 TTS（同步返回 base64）
export async function volcengineAudio(
  modelId: string,
  p: AudioPayload,
): Promise<BinaryResult> {
  const text = p.text || p.prompt;
  const data = await httpJson<{ data?: { audio?: string } }>(`${BASE}/tts`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      model: modelId,
      input: text,
      response_format: p.format === "wav" ? "wav" : "mp3",
    }),
  });
  const b64 = data.data?.audio;
  if (!b64) throw new Error("豆包语音任务无结果");
  const ext = p.format === "wav" ? "wav" : "mp3";
  return {
    kind: "binary",
    data: Buffer.from(b64, "base64"),
    mimeType: ext === "wav" ? "audio/wav" : "audio/mpeg",
    ext,
    usage: { chars: text.length },
  };
}

// 音频：Seed Audio 1.5（Content Generation API，同步返回 URL）。
// 文生音频 / 音图视频参考 / 分轨 / 翻配；此处按「文生音频」最小接入。
export async function volcengineSeedAudio(
  modelId: string,
  p: AudioPayload,
): Promise<BinaryResult> {
  const text = p.text || p.prompt;
  // Seed Audio 1.5 仅支持 wav/mp3/pcm/ogg_opus；ogg_opus 固定 48000，其余默认 44100
  const fmt = p.format === "ogg_opus" ? "ogg_opus" : p.format === "mp3" ? "mp3" : "wav";
  const data = await httpJson<{
    content?: { audios?: { url?: string }[] };
    error?: { message?: string };
  }>(`${BASE}/contents/generations`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      model: modelId,
      content: [{ type: "text", text }],
      output_format: fmt,
      audio_config: { sample_rate: fmt === "ogg_opus" ? 48000 : 44100 },
    }),
  }, { timeoutMs: 5 * 60_000, retries: 0 });
  const url = data.content?.audios?.[0]?.url;
  if (!url) throw new Error(data.error?.message || "Seed Audio 音频任务无结果");

  const dl = await downloadBuffer(url);
  const ext = fmt === "ogg_opus" ? "ogg" : fmt === "mp3" ? "mp3" : "wav";
  const mimeType = ext === "ogg" ? "audio/ogg" : ext === "mp3" ? "audio/mpeg" : "audio/wav";
  return {
    kind: "binary",
    data: dl.data,
    mimeType,
    ext,
    usage: { chars: text.length },
  };
}
