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

// 视频：Seedance 文生/图生（异步任务）
export async function volcengineVideo(
  modelId: string,
  p: VideoPayload,
): Promise<BinaryResult> {
  const content: {
    type: string;
    text?: string;
    role?: string;
    image_url?: { url: string };
  }[] = [];
  // 首帧 / 尾帧：图生视频（首尾帧需显式 role）
  if (p.firstFrameUrl) {
    content.push({
      type: "image_url",
      role: "first_frame",
      image_url: { url: p.firstFrameUrl },
    });
  }
  if (p.lastFrameUrl) {
    content.push({
      type: "image_url",
      role: "last_frame",
      image_url: { url: p.lastFrameUrl },
    });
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
