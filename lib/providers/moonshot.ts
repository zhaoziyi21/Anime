import type { TextPayload, TextResult } from "./types";
import { openaiText } from "./openai";

// Moonshot Kimi 文本（OpenAI 兼容），需要 MOONSHOT_API_KEY。
export async function moonshotText(
  modelId: string,
  p: TextPayload,
): Promise<TextResult> {
  const key = process.env.MOONSHOT_API_KEY;
  if (!key) throw new Error("MOONSHOT_API_KEY 未配置");
  return openaiText({
    baseUrl: "https://api.moonshot.cn/v1/chat/completions",
    apiKey: key,
    model: modelId,
    payload: p,
  });
}
