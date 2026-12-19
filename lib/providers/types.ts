export type JobType = "TEXT" | "IMAGE" | "VIDEO" | "AUDIO" | "VISION";

export type TextResult = {
  kind: "text";
  text: string;
  usage: { promptTokens: number; completionTokens: number };
  vendorTaskId?: string;
};

export type BinaryResult = {
  kind: "binary";
  data: Buffer;
  mimeType: string;
  ext: string;
  usage: Record<string, number>;
  vendorTaskId?: string;
};

export type GenerationResult = TextResult | BinaryResult;

// 各类型任务的入参（payload）
export type TextPayload = {
  prompt: string;
  maxTokens?: number;
  jsonMode?: boolean;
  // 多模态文本模型「看图」用：图片资产 ID（客户端提交，服务端解析为 imageUrls 的 data URL）
  imageIds?: string[];
  // 已解析好的图片 data URL（供 OpenAI 兼容 provider 的 image_url 直接使用）
  imageUrls?: string[];
};

export type ImagePayload = {
  prompt: string;
  count: number;
  width: number;
  height: number;
  // 参考图资产 ID（一致性系统 P1-4 用；provider 侧由上层解析成 URL/Base64 传入）
  refImageIds?: string[];
  // 已解析好的参考图 URL（供 provider 直接使用）
  refImageUrls?: string[];
};

export type VideoResolution = "480p" | "720p" | "1080p";

export type VideoPayload = {
  prompt: string;
  seconds: number;
  ratio?: "16:9" | "9:16" | "1:1";
  resolution?: VideoResolution;
  camera?: string; // 运镜提示词
  firstFrameUrl?: string; // 首帧（图生视频，公网 URL）
  lastFrameUrl?: string; // 尾帧（公网 URL）
  // 参考素材（Seedance 2.0 全模态参考；assetId 由 provider 解析成本地文件 → base64/上传）
  firstFrameId?: string; // 首帧资产 ID
  lastFrameId?: string; // 尾帧资产 ID
  refImageIds?: string[]; // 参考图资产 ID
  refVideoIds?: string[]; // 参考视频资产 ID
  refAudioIds?: string[]; // 参考音频资产 ID
};

export type AudioPayload = {
  prompt: string;
  text?: string;
  mode?: "tts" | "voice" | "music";
  language?: string;
  sampleRate?: number;
  format?: "wav" | "mp3" | "ogg_opus";
  voiceId?: string; // 音色复刻源
};

// 图反推提示词（图生文）：视觉模型看图 → 输出提示词
export type VisionPayload = {
  prompt: string; // 反推指令
  imageUrl: string; // 待理解的图片
  maxTokens?: number;
};

export type Payload = TextPayload | ImagePayload | VideoPayload | AudioPayload | VisionPayload;
