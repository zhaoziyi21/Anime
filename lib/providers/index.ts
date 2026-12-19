import { getModel } from "@/lib/models.config";
import type { JobType, Payload, GenerationResult, TextPayload } from "./types";
import { assetDataUrl } from "./assets";
import { mockText, mockImage, mockVideo, mockAudio, mockVision } from "./mock";
import { deepseekText } from "./deepseek";
import { qwenText, qwenImage, qwenVideo, qwenAudio } from "./qwen";
import { moonshotText } from "./moonshot";
import { zhipuText, zhipuImage } from "./zhipu";
import {
  volcengineText,
  volcengineImage,
  volcengineVideo,
  volcengineAudio,
  volcengineSeedAudio,
} from "./volcengine";
import {
  minimaxImage,
  minimaxVideo,
  minimaxSpeech,
  minimaxMusic,
} from "./minimax";
import { klingImage, klingVideo } from "./kling";
import { viduVideo } from "./vidu";
import { gatewayText, gatewayImage, gatewayVision } from "./gateway";

// 按模型 + 任务类型分发到具体 provider。
export async function runProvider(
  modelId: string,
  type: JobType,
  payload: Payload,
): Promise<GenerationResult> {
  const model = getModel(modelId);

  // 多模态文本：把客户端提交的图片资产 ID 解析为 base64 data URL，供 provider 直接发送给模型
  if (type === "TEXT") {
    const tp = payload as TextPayload;
    if (tp.imageIds?.length) {
      tp.imageUrls = await Promise.all(tp.imageIds.map((id) => assetDataUrl(id)));
    }
  }

  if (model?.mock) return runMock(type, payload);
  if (model?.gateway) return runGateway(modelId, type, payload);

  if (type === "TEXT") {
    if (modelId.startsWith("deepseek")) return deepseekText(modelId, payload as any);
    if (modelId.startsWith("qwen3")) return qwenText(modelId, payload as any);
    if (modelId.startsWith("kimi-")) return moonshotText(modelId, payload as any);
    if (modelId.startsWith("glm-")) return zhipuText(modelId, payload as any);
    if (modelId.startsWith("doubao-")) return volcengineText(modelId, payload as any);
  }

  if (type === "IMAGE") {
    if (modelId.startsWith("qwen-image")) return qwenImage(modelId, payload as any);
    if (modelId.startsWith("seedream")) return volcengineImage(model?.apiModel ?? modelId, payload as any);
    if (modelId.startsWith("kling-image")) return klingImage(modelId, payload as any);
    if (modelId.startsWith("image-01")) return minimaxImage(modelId, payload as any);
    if (modelId.startsWith("cogview")) return zhipuImage(modelId, payload as any);
  }

  if (type === "VIDEO") {
    if (modelId.startsWith("wan")) return qwenVideo(modelId, payload as any);
    if (modelId.startsWith("kling-4.0")) return klingVideo(modelId, payload as any);
    if (modelId.startsWith("seedance")) return volcengineVideo(model?.apiModel ?? modelId, payload as any);
    if (modelId.startsWith("minimax-video")) return minimaxVideo(modelId, payload as any);
    if (modelId.startsWith("vidu")) return viduVideo(modelId, payload as any);
  }

  if (type === "AUDIO") {
    if (modelId.startsWith("cosyvoice")) return qwenAudio(modelId, payload as any);
    if (modelId.startsWith("seed-audio")) return volcengineSeedAudio(model?.apiModel ?? modelId, payload as any);
    if (modelId.startsWith("doubao-tts")) return volcengineAudio(modelId, payload as any);
    if (modelId.startsWith("speech-")) return minimaxSpeech(modelId, payload as any);
    if (modelId.startsWith("music-")) return minimaxMusic(modelId, payload as any);
  }

  throw new Error(
    `模型 ${modelId} 尚未接入 provider（需在 lib/providers 实现适配并配置 API key）`,
  );
}

function runMock(type: JobType, payload: Payload): Promise<GenerationResult> {
  switch (type) {
    case "TEXT":
      return mockText(payload as Parameters<typeof mockText>[0]);
    case "IMAGE":
      return mockImage(payload as Parameters<typeof mockImage>[0]);
    case "VIDEO":
      return mockVideo(payload as Parameters<typeof mockVideo>[0]);
    case "AUDIO":
      return mockAudio(payload as Parameters<typeof mockAudio>[0]);
    case "VISION":
      return mockVision(payload as Parameters<typeof mockVision>[0]);
  }
}

// 中转网关（OpenAI 兼容）：目前接入文本与图片；视频/音频上游协议未稳定，暂不接入。
function runGateway(
  modelId: string,
  type: JobType,
  payload: Payload,
): Promise<GenerationResult> {
  switch (type) {
    case "TEXT":
      return gatewayText(modelId, payload as Parameters<typeof gatewayText>[1]);
    case "IMAGE":
      return gatewayImage(modelId, payload as Parameters<typeof gatewayImage>[1]);
    case "VISION":
      return gatewayVision(modelId, payload as Parameters<typeof gatewayVision>[1]);
    default:
      throw new Error(`网关模型 ${modelId} 暂不支持该任务类型（${type}）`);
  }
}
