// 模型列表与用量单价（仅服务端）。前端通过 /api/models 拉取，不接触 key。
// 注意：以下单价为「略高于官网」的占位值，需按各平台官网逐一核对后人工维护（单位：分）。
export type Capability = "text" | "image" | "video" | "audio" | "vision";

export type ModelPricing = {
  text?: { perKTokenCents: number }; // 元/千 token → 分
  image?: { perImageCents: number }; // 元/张 → 分
  video?: { perSecondCents: number }; // 元/秒 → 分
  audio?: { perKCharCents: number }; // 元/千字符 → 分
  vision?: { perImageCents: number }; // 元/张（图反推）→ 分
};

export type ModelDef = {
  id: string;
  name: string;
  vendor: string;
  capability: Capability;
  strong: string;
  pricing: ModelPricing;
  maxVideoSeconds?: number;
  mock?: boolean;
  // 走 lib/providers/gateway.ts（OpenAI 兼容中转网关，AI_GATEWAY_API_KEY）
  gateway?: boolean;
  // 厂商 API 实际 Model ID（或推理接入点 ep-xxx）；与内部 id 不同时填写，调用时优先使用
  apiModel?: string;
  // 视频模型支持的清晰度（省略则默认全部 480p/720p/1080p）
  videoResolutions?: ("480p" | "720p" | "1080p")[];
  // 是否支持参考视频 / 参考音频（全模态参考生视频，目前仅 Seedance 2.0 系列）
  supportsReferenceVideo?: boolean;
  supportsReferenceAudio?: boolean;
  // 文本模型是否支持多模态「看图」（图片作为消息内容发送给模型）
  supportsVision?: boolean;
};

export const MODELS: ModelDef[] = [
  // ---- 测试模型（无 key 时可用，验证全链路）----
  { id: "mock-text", name: "文本测试", vendor: "内置", capability: "text", strong: "测试", pricing: { text: { perKTokenCents: 1 } }, mock: true },
  { id: "mock-image", name: "图片测试", vendor: "内置", capability: "image", strong: "测试", pricing: { image: { perImageCents: 2 } }, mock: true },
  { id: "mock-video", name: "视频测试", vendor: "内置", capability: "video", strong: "测试", pricing: { video: { perSecondCents: 1 } }, maxVideoSeconds: 10, mock: true },
  { id: "mock-audio", name: "音频测试", vendor: "内置", capability: "audio", strong: "测试", pricing: { audio: { perKCharCents: 1 } }, mock: true },
  { id: "mock-vision", name: "视觉测试", vendor: "内置", capability: "vision", strong: "测试（图反推）", pricing: { vision: { perImageCents: 1 } }, mock: true },

  // ---- 文本 ----
  { id: "deepseek-flash", name: "deepseek-flash", vendor: "深度求索", capability: "text", strong: "通用对话 / 看图（非思考）", pricing: { text: { perKTokenCents: 200 } }, supportsVision: true },
  { id: "deepseek-v4-pro", name: "deepseek-v4-pro", vendor: "深度求索", capability: "text", strong: "旗舰推理（非思考）", pricing: { text: { perKTokenCents: 800 } } },
  { id: "qwen3-max", name: "qwen3-max", vendor: "阿里云百炼", capability: "text", strong: "通用对话（旗舰）", pricing: { text: { perKTokenCents: 500 } } },
  { id: "qwen3-plus", name: "qwen3-plus", vendor: "阿里云百炼", capability: "text", strong: "通用对话（均衡）", pricing: { text: { perKTokenCents: 200 } } },
  { id: "qwen3-flash", name: "qwen3-flash", vendor: "阿里云百炼", capability: "text", strong: "通用对话（极速）", pricing: { text: { perKTokenCents: 100 } } },
  { id: "glm-5", name: "glm-5", vendor: "智谱", capability: "text", strong: "通用对话 / 推理", pricing: { text: { perKTokenCents: 500 } } },
  { id: "glm-4.6", name: "glm-4.6", vendor: "智谱", capability: "text", strong: "通用对话", pricing: { text: { perKTokenCents: 200 } } },
  { id: "kimi-k2-turbo", name: "kimi-k2-turbo", vendor: "Moonshot", capability: "text", strong: "长文本", pricing: { text: { perKTokenCents: 500 } } },
  { id: "kimi-k2-thinking-turbo", name: "kimi-k2-thinking-turbo", vendor: "Moonshot", capability: "text", strong: "推理", pricing: { text: { perKTokenCents: 800 } } },
  { id: "doubao-seed-2.1-pro", name: "doubao-seed-2.1-pro", vendor: "火山引擎", capability: "text", strong: "通用对话", pricing: { text: { perKTokenCents: 500 } } },
  { id: "doubao-seed-2.1-turbo", name: "doubao-seed-2.1-turbo", vendor: "火山引擎", capability: "text", strong: "通用对话", pricing: { text: { perKTokenCents: 100 } } },

  // ---- 图片 ----
  { id: "seedream-5.5", name: "Doubao-Seedream-5.5", vendor: "火山引擎", capability: "image", strong: "文生图 / 编辑 / 参考图", pricing: { image: { perImageCents: 40 } }, apiModel: "doubao-seedream-5-5-261028" },
  { id: "seedream-5.0-pro", name: "Doubao-Seedream-5.0-pro", vendor: "火山引擎", capability: "image", strong: "文生图", pricing: { image: { perImageCents: 35 } }, apiModel: "doubao-seedream-5-0-pro-260628" },
  { id: "seedream-5.0-flash", name: "Doubao-Seedream-5.0-flash", vendor: "火山引擎", capability: "image", strong: "文生图（快速）", pricing: { image: { perImageCents: 15 } }, apiModel: "doubao-seedream-5-0-flash-260915" },
  { id: "seedream-4.0", name: "Doubao-Seedream-4.0", vendor: "火山引擎", capability: "image", strong: "文生图 / 图生图", pricing: { image: { perImageCents: 30 } }, apiModel: "doubao-seedream-4-0-260415" },
  { id: "qwen-image-2.0", name: "Qwen-Image-2.0", vendor: "阿里云百炼", capability: "image", strong: "文生图 / 图编辑", pricing: { image: { perImageCents: 30 } } },
  { id: "qwen-image-2.0-pro", name: "Qwen-Image-2.0 Pro", vendor: "阿里云百炼", capability: "image", strong: "文生图（高精）", pricing: { image: { perImageCents: 45 } } },
  { id: "kling-image-4.0", name: "Kling Image 4.0", vendor: "快手可灵", capability: "image", strong: "原生 8K / 汉字", pricing: { image: { perImageCents: 50 } } },
  { id: "image-01", name: "image-01", vendor: "MiniMax", capability: "image", strong: "角色参考", pricing: { image: { perImageCents: 40 } } },
  { id: "cogview-4", name: "cogview-4", vendor: "智谱", capability: "image", strong: "汉字 / 任意分辨率", pricing: { image: { perImageCents: 25 } } },

  // ---- 视频 ----
  { id: "kling-4.0", name: "Kling 4.0", vendor: "快手可灵", capability: "video", strong: "文生/图生/首尾帧", pricing: { video: { perSecondCents: 60 } }, maxVideoSeconds: 10 },
  { id: "kling-4.0-flash", name: "Kling 4.0 Flash", vendor: "快手可灵", capability: "video", strong: "快速生成", pricing: { video: { perSecondCents: 30 } }, maxVideoSeconds: 10 },
  { id: "seedance-2.0", name: "Doubao-Seedance-2.0", vendor: "火山引擎", capability: "video", strong: "文生/图生/参考生视频", pricing: { video: { perSecondCents: 50 } }, maxVideoSeconds: 15, apiModel: "doubao-seedance-2-0-260128", videoResolutions: ["480p", "720p", "1080p"], supportsReferenceVideo: true, supportsReferenceAudio: true },
  { id: "seedance-2.0-fast", name: "Doubao-Seedance-2.0-fast", vendor: "火山引擎", capability: "video", strong: "快速生成", pricing: { video: { perSecondCents: 30 } }, maxVideoSeconds: 15, apiModel: "doubao-seedance-2-0-fast-260128", videoResolutions: ["480p", "720p"], supportsReferenceVideo: true, supportsReferenceAudio: true },
  { id: "seedance-2.0-mini", name: "Doubao-Seedance-2.0-mini", vendor: "火山引擎", capability: "video", strong: "快速生成（轻量）", pricing: { video: { perSecondCents: 20 } }, maxVideoSeconds: 15, apiModel: "doubao-seedance-2-0-mini-260615", videoResolutions: ["480p", "720p"], supportsReferenceVideo: true, supportsReferenceAudio: true },
  { id: "minimax-video-h3", name: "minimax-video-h3", vendor: "MiniMax", capability: "video", strong: "首尾帧/运镜", pricing: { video: { perSecondCents: 40 } }, maxVideoSeconds: 10 },
  { id: "minimax-video-h3-max", name: "minimax-video-h3-max", vendor: "MiniMax", capability: "video", strong: "首尾帧/运镜（高精）", pricing: { video: { perSecondCents: 50 } }, maxVideoSeconds: 10 },
  { id: "minimax-video-v2.3", name: "minimax-video-v2.3", vendor: "MiniMax", capability: "video", strong: "文生/图生", pricing: { video: { perSecondCents: 35 } }, maxVideoSeconds: 10 },
  { id: "minimax-video-v2.3-fast", name: "minimax-video-v2.3-fast", vendor: "MiniMax", capability: "video", strong: "快速生成", pricing: { video: { perSecondCents: 20 } }, maxVideoSeconds: 10 },
  { id: "wan3.0-video-prime", name: "wan3.0-video-prime", vendor: "阿里云万相", capability: "video", strong: "参考生视频", pricing: { video: { perSecondCents: 35 } }, maxVideoSeconds: 10 },
  { id: "wan2.7", name: "wan2.7", vendor: "阿里云万相", capability: "video", strong: "文生/图生", pricing: { video: { perSecondCents: 25 } }, maxVideoSeconds: 10 },
  { id: "vidu-reference2video", name: "viduq3-drama_reference2video", vendor: "生数 Vidu", capability: "video", strong: "参考生视频（短剧）", pricing: { video: { perSecondCents: 40 } }, maxVideoSeconds: 8 },

  // ---- 音频 ----
  { id: "doubao-tts-2.0", name: "豆包语音合成 2.0", vendor: "火山引擎", capability: "audio", strong: "配音旁白 / 音色复刻", pricing: { audio: { perKCharCents: 20 } } },
  { id: "seed-audio-1.5", name: "Doubao-Seed-Audio-1.5", vendor: "火山引擎", capability: "audio", strong: "语音合成 / 音效 / 配乐", pricing: { audio: { perKCharCents: 60 } }, apiModel: "doubao-seed-audio-1-5-261128" },
  { id: "speech-2.8-hd", name: "speech-2.8-hd", vendor: "MiniMax", capability: "audio", strong: "情绪渲染 / 音色复刻", pricing: { audio: { perKCharCents: 30 } } },
  { id: "cosyvoice-v3-plus", name: "cosyvoice-v3-plus", vendor: "阿里云百炼", capability: "audio", strong: "配音旁白", pricing: { audio: { perKCharCents: 20 } } },
  { id: "music-3.0", name: "music-3.0", vendor: "MiniMax", capability: "audio", strong: "音乐配乐", pricing: { audio: { perKCharCents: 50 } } },

  // ---- AI 中转网关（OpenAI 兼容，一个 key 聚合多厂商；模型 ID 以网关 /v1/models 为准）----
  { id: "gpt-6-sol", name: "gpt-6-sol", vendor: "AI中转", capability: "text", strong: "通用对话 / 看图", pricing: { text: { perKTokenCents: 300 } }, gateway: true, supportsVision: true },
  { id: "DeepSeek-V4-Pro", name: "DeepSeek-V4-Pro", vendor: "AI中转", capability: "text", strong: "深度推理 / 看图", pricing: { text: { perKTokenCents: 400 } }, gateway: true, supportsVision: true },
  { id: "qwen3.8-max", name: "qwen3.8-max", vendor: "AI中转", capability: "text", strong: "通用对话 / 看图", pricing: { text: { perKTokenCents: 300 } }, gateway: true, supportsVision: true },
  { id: "grok-4.6", name: "grok-4.6", vendor: "AI中转", capability: "text", strong: "通用对话 / 看图", pricing: { text: { perKTokenCents: 300 } }, gateway: true, supportsVision: true },
  { id: "gpt-image-2", name: "gpt-image-2", vendor: "AI中转", capability: "image", strong: "文生图", pricing: { image: { perImageCents: 60 } }, gateway: true },
  { id: "qwen-image-3.0", name: "qwen-image-3.0", vendor: "AI中转", capability: "image", strong: "文生图", pricing: { image: { perImageCents: 40 } }, gateway: true },
  { id: "qwen3-vl-plus", name: "qwen3-vl-plus", vendor: "AI中转", capability: "vision", strong: "视觉理解/图生文", pricing: { vision: { perImageCents: 30 } }, gateway: true },
];

export function getModel(id: string): ModelDef | undefined {
  return MODELS.find((m) => m.id === id);
}

export function modelsByCapability(capability: Capability): ModelDef[] {
  return MODELS.filter((m) => m.capability === capability);
}
