import type { TextPayload, ImagePayload, TextResult, BinaryResult } from "./types";
import { httpJson, downloadBuffer, extFromMime } from "./http";
import { openaiText } from "./openai";

// 智谱：GLM 文本（OpenAI 兼容）+ CogView 图片。需要 ZHIPU_API_KEY。

const BASE = "https://open.bigmodel.cn/api/paas/v4";

function key(): string {
  const k = process.env.ZHIPU_API_KEY;
  if (!k) throw new Error("ZHIPU_API_KEY 未配置");
  return k;
}

export async function zhipuText(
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

export async function zhipuImage(
  modelId: string,
  p: ImagePayload,
): Promise<BinaryResult> {
  const data = await httpJson<{ data?: { url?: string }[] }>(
    `${BASE}/images/generations`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: modelId,
        prompt: p.prompt,
        size: `${p.width}x${p.height}`,
        // 图生图 / 参考图：CogView-4 通过 image 传入参考图 URL 数组
        ...(p.refImageUrls?.length ? { image: p.refImageUrls } : {}),
      }),
    },
  );
  const url = data.data?.[0]?.url;
  if (!url) throw new Error("智谱图片任务无结果");
  const dl = await downloadBuffer(url);
  return {
    kind: "binary",
    data: dl.data,
    mimeType: dl.mimeType || "image/png",
    ext: extFromMime(dl.mimeType, "png"),
    usage: { images: Math.max(1, p.count || 1), width: p.width, height: p.height },
  };
}
