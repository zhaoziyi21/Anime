import type { TextPayload, TextResult } from "./types";
import { openaiText } from "./openai";

// DeepSeek 文本（OpenAI 兼容接口），真实调用。需要 DEEPSEEK_API_KEY。
export async function deepseekText(
  modelId: string,
  p: TextPayload,
): Promise<TextResult> {
  const key = process.env.DEEPSEEK_API_KEY;
  if (!key) throw new Error("DEEPSEEK_API_KEY 未配置");
  return openaiText({
    baseUrl: "https://api.deepseek.com/chat/completions",
    apiKey: key,
    model: modelId,
    payload: p,
  });
}
