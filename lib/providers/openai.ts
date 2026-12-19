import type { TextPayload, VisionPayload, TextResult } from "./types";
import { httpJson } from "./http";

// 通用 OpenAI 兼容文本补全（DeepSeek / 通义 / Kimi / 智谱 / 火山 Ark 均可用）。
export async function openaiText(opts: {
  baseUrl: string;
  apiKey: string;
  model: string;
  payload: TextPayload;
  // 厂商扩展字段（如 DeepSeek 的 thinking 开关），原样合并进请求体
  extraBody?: Record<string, unknown>;
}): Promise<TextResult> {
  const imageUrls = opts.payload.imageUrls ?? [];
  const content = imageUrls.length
    ? [
        { type: "text", text: opts.payload.prompt },
        ...imageUrls.map((url) => ({ type: "image_url", image_url: { url } })),
      ]
    : opts.payload.prompt;

  const data = await httpJson<{
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  }>(opts.baseUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${opts.apiKey}`,
    },
    body: JSON.stringify({
      model: opts.model,
      messages: [{ role: "user", content }],
      max_tokens: opts.payload.maxTokens ?? 1024,
      stream: false,
      ...(opts.payload.jsonMode ? { response_format: { type: "json_object" } } : {}),
      ...(opts.extraBody ?? {}),
    }),
  });

  const text = data.choices?.[0]?.message?.content ?? "";
  return {
    kind: "text",
    text,
    usage: {
      promptTokens: data.usage?.prompt_tokens ?? 0,
      completionTokens: data.usage?.completion_tokens ?? 0,
    },
  };
}

// 通用 OpenAI 兼容视觉补全（图生文）：messages 里带 image_url content。
export async function openaiVision(opts: {
  baseUrl: string;
  apiKey: string;
  model: string;
  payload: VisionPayload;
}): Promise<TextResult> {
  const data = await httpJson<{
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  }>(opts.baseUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${opts.apiKey}`,
    },
    body: JSON.stringify({
      model: opts.model,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: opts.payload.prompt },
            { type: "image_url", image_url: { url: opts.payload.imageUrl } },
          ],
        },
      ],
      max_tokens: opts.payload.maxTokens ?? 1024,
      stream: false,
    }),
  });

  const text = data.choices?.[0]?.message?.content ?? "";
  return {
    kind: "text",
    text,
    usage: {
      promptTokens: data.usage?.prompt_tokens ?? 0,
      completionTokens: data.usage?.completion_tokens ?? 0,
    },
  };
}
