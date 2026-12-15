import type { TextPayload, TextResult } from "./types";
import { httpJson } from "./http";

// 通用 OpenAI 兼容文本补全（DeepSeek / 通义 / Kimi / 智谱 / 火山 Ark 均可用）。
export async function openaiText(opts: {
  baseUrl: string;
  apiKey: string;
  model: string;
  payload: TextPayload;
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
      messages: [{ role: "user", content: opts.payload.prompt }],
      max_tokens: opts.payload.maxTokens ?? 1024,
      stream: false,
      ...(opts.payload.jsonMode ? { response_format: { type: "json_object" } } : {}),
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
