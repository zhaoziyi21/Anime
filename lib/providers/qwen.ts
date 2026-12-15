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

// 阿里云百炼（DashScope）：文本（OpenAI 兼容）+ 图片/视频/音频（原生异步任务）。
// 需要 QWEN_API_KEY。模型名以控制台实际可用 ID 为准（此处按需求文档核对结果，可微调映射）。

const BASE = "https://dashscope.aliyuncs.com";

function key(): string {
  const k = process.env.QWEN_API_KEY;
  if (!k) throw new Error("QWEN_API_KEY 未配置");
  return k;
}

const authHeaders = () => ({ Authorization: `Bearer ${key()}` });

// 文本：qwen3-* 走 OpenAI 兼容模式
export function qwenText(modelId: string, p: TextPayload): Promise<TextResult> {
  return openaiText({
    baseUrl: `${BASE}/compatible-mode/v1/chat/completions`,
    apiKey: key(),
    model: modelId,
    payload: p,
  });
}

// 图片（异步任务）
export async function qwenImage(
  modelId: string,
  p: ImagePayload,
): Promise<BinaryResult> {
  const apiModel = { "qwen-image-2.0": "qwen-image" }[modelId] ?? modelId;
  const submit = await httpJson<{
    output?: { task_id?: string; task_status?: string };
  }>(
    `${BASE}/api/v1/services/aigc/text2image/image-synthesis`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...authHeaders(),
        "X-DashScope-Async": "enable",
      },
      body: JSON.stringify({
        model: apiModel,
        input: {
          prompt: p.prompt,
          // 图生图 / 参考图：qwen-image 通过 input.images 传入参考图 URL 数组
          ...(p.refImageUrls?.length ? { images: p.refImageUrls } : {}),
        },
        parameters: { size: `${p.width}*${p.height}`, n: Math.max(1, p.count || 1) },
      }),
    },
  );
  const taskId = submit.output?.task_id;
  if (!taskId) throw new Error("图片任务提交失败：无 task_id");

  const url = await pollUntil<string>(async () => {
    const r = await httpJson<{
      output?: { task_status?: string; results?: { url?: string }[]; message?: string };
    }>(`${BASE}/api/v1/tasks/${taskId}`, { headers: authHeaders() });
    const st = r.output?.task_status;
    if (st === "SUCCEEDED") {
      const u = r.output?.results?.[0]?.url;
      if (!u) return { done: true, error: "图片任务无结果 URL" };
      return { done: true, value: u };
    }
    if (st === "FAILED" || st === "CANCELED") {
      return { done: true, error: r.output?.message || `任务状态 ${st}` };
    }
    return { done: false };
  });

  const dl = await downloadBuffer(url);
  return {
    kind: "binary",
    data: dl.data,
    mimeType: dl.mimeType || "image/png",
    ext: extFromMime(dl.mimeType, "png"),
    usage: { images: Math.max(1, p.count || 1), width: p.width, height: p.height },
    vendorTaskId: taskId,
  };
}

// 视频（异步任务）
export async function qwenVideo(
  modelId: string,
  p: VideoPayload,
): Promise<BinaryResult> {
  const size = videoSize(p);
  const submit = await httpJson<{
    output?: { task_id?: string; task_status?: string };
  }>(
    `${BASE}/api/v1/services/aigc/video-generation/video-synthesis`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...authHeaders(),
        "X-DashScope-Async": "enable",
      },
      body: JSON.stringify({
        model: modelId,
        input: { prompt: p.prompt, ...(p.firstFrameUrl ? { img_url: p.firstFrameUrl } : {}) },
        parameters: { size, duration: p.seconds },
      }),
    },
  );
  const taskId = submit.output?.task_id;
  if (!taskId) throw new Error("视频任务提交失败：无 task_id");

  const url = await pollUntil<string>(async () => {
    const r = await httpJson<{
      output?: { task_status?: string; video_url?: string; results?: { url?: string }[]; message?: string };
    }>(`${BASE}/api/v1/tasks/${taskId}`, { headers: authHeaders() });
    const st = r.output?.task_status;
    if (st === "SUCCEEDED") {
      const u = r.output?.video_url || r.output?.results?.[0]?.url;
      if (!u) return { done: true, error: "视频任务无结果 URL" };
      return { done: true, value: u };
    }
    if (st === "FAILED" || st === "CANCELED") {
      return { done: true, error: r.output?.message || `任务状态 ${st}` };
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

// 音频（CosyVoice TTS，异步任务）
export async function qwenAudio(
  modelId: string,
  p: AudioPayload,
): Promise<BinaryResult> {
  const text = p.text || p.prompt;
  const submit = await httpJson<{
    output?: { task_id?: string; task_status?: string };
  }>(
    `${BASE}/api/v1/services/aigc/multimodal-generation/generation`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...authHeaders(),
        "X-DashScope-Async": "enable",
      },
      body: JSON.stringify({
        model: modelId,
        input: { messages: [{ role: "user", content: [{ text }] }] },
        parameters: p.voiceId ? { voice: p.voiceId } : undefined,
      }),
    },
  );
  const taskId = submit.output?.task_id;
  if (!taskId) throw new Error("音频任务提交失败：无 task_id");

  const url = await pollUntil<string>(async () => {
    const r = await httpJson<{
      output?: {
        task_status?: string;
        results?: { url?: string }[];
        audio?: { url?: string };
        choices?: { message?: { content?: { audio?: { url?: string } }[] } }[];
        message?: string;
      };
    }>(`${BASE}/api/v1/tasks/${taskId}`, { headers: authHeaders() });
    const st = r.output?.task_status;
    if (st === "SUCCEEDED") {
      const u =
        r.output?.audio?.url ||
        r.output?.results?.[0]?.url ||
        r.output?.choices?.[0]?.message?.content?.find((c) => c.audio?.url)?.audio?.url;
      if (!u) return { done: true, error: "音频任务无结果 URL" };
      return { done: true, value: u };
    }
    if (st === "FAILED" || st === "CANCELED") {
      return { done: true, error: r.output?.message || `任务状态 ${st}` };
    }
    return { done: false };
  });

  const dl = await downloadBuffer(url);
  return {
    kind: "binary",
    data: dl.data,
    mimeType: dl.mimeType || "audio/mpeg",
    ext: extFromMime(dl.mimeType, "mp3"),
    usage: { chars: text.length },
    vendorTaskId: taskId,
  };
}

function videoSize(p: VideoPayload): string {
  if (p.resolution === "1080p") return "1920*1080";
  if (p.resolution === "480p") return "854*480";
  if (p.ratio === "9:16") return "720*1280";
  if (p.ratio === "1:1") return "720*720";
  return "1280*720";
}
