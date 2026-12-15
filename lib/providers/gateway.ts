import type { TextPayload, ImagePayload, VisionPayload, TextResult, BinaryResult } from "./types";
import { httpJson, downloadBuffer, extFromMime } from "./http";
import { openaiText, openaiVision } from "./openai";

// AI 中转网关（OpenAI 兼容 /v1）。一个 key 聚合多家厂商的文本/图片模型。
// 需要 AI_GATEWAY_API_KEY；AI_GATEWAY_BASE_URL 默认 https://api.884819.xyz/v1。
// 模型 ID 以网关 /v1/models 返回为准（本项目的网关模型在 lib/models.config.ts 中维护）。

function baseUrl(): string {
  const b = process.env.AI_GATEWAY_BASE_URL || "https://api.884819.xyz/v1";
  return b.replace(/\/+$/, "");
}

function key(): string {
  const k = process.env.AI_GATEWAY_API_KEY;
  if (!k) throw new Error("AI_GATEWAY_API_KEY 未配置（中转网关密钥）");
  return k;
}

const authHeaders = () => ({ Authorization: `Bearer ${key()}` });

// 文本：走 OpenAI 兼容 /chat/completions。
export function gatewayText(modelId: string, p: TextPayload): Promise<TextResult> {
  return openaiText({
    baseUrl: `${baseUrl()}/chat/completions`,
    apiKey: key(),
    model: modelId,
    payload: p,
  });
}

// 视觉（图生文）：走 OpenAI 兼容 /chat/completions（带 image_url content）。
export function gatewayVision(modelId: string, p: VisionPayload): Promise<TextResult> {
  return openaiVision({
    baseUrl: `${baseUrl()}/chat/completions`,
    apiKey: key(),
    model: modelId,
    payload: p,
  });
}

// 图片：走 OpenAI 兼容 /images/generations（返回 url 或 b64_json）。
// 网关图片生成可能较慢，单请求超时放宽到 15 分钟且不自动重试（由任务层按需重试）。
export async function gatewayImage(
  modelId: string,
  p: ImagePayload,
): Promise<BinaryResult> {
  const data = await httpJson<{ data?: { url?: string; b64_json?: string }[] }>(
    `${baseUrl()}/images/generations`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...authHeaders(),
      },
      body: JSON.stringify({
        model: modelId,
        prompt: p.prompt,
        n: Math.max(1, p.count || 1),
        size: `${p.width}x${p.height}`,
        ...(p.refImageUrls?.length ? { image: p.refImageUrls } : {}),
      }),
    },
    { timeoutMs: 15 * 60_000, retries: 0 },
  );

  const first = data.data?.[0];
  let buf: Buffer;
  let mime = "image/png";
  if (first?.url) {
    const dl = await downloadBuffer(first.url);
    buf = dl.data;
    mime = dl.mimeType || mime;
  } else if (first?.b64_json) {
    buf = Buffer.from(first.b64_json, "base64");
  } else {
    throw new Error("网关图片任务无结果");
  }

  return {
    kind: "binary",
    data: buf,
    mimeType: mime,
    ext: extFromMime(mime, "png"),
    usage: { images: Math.max(1, p.count || 1), width: p.width, height: p.height },
  };
}
