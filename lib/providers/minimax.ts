import type {
  ImagePayload,
  VideoPayload,
  AudioPayload,
  BinaryResult,
} from "./types";
import { httpJson, pollUntil, downloadBuffer, extFromMime } from "./http";

// MiniMax（海螺）：image-01 / minimax-video-* / speech-2.8-hd / music-3.0。
// 需要 MINIMAX_API_KEY；部分接口还需 MINIMAX_GROUP_ID（存在则作为 GroupId 传入）。
// 端点与字段以官方开放平台文档为准，接入时逐一核对。

const BASE = "https://api.minimaxi.chat/v1";

function key(): string {
  const k = process.env.MINIMAX_API_KEY;
  if (!k) throw new Error("MINIMAX_API_KEY 未配置");
  return k;
}

// 追加 GroupId 查询参数（存在时）
function withGroup(path: string, extra?: Record<string, string>): string {
  const params = new URLSearchParams();
  const g = process.env.MINIMAX_GROUP_ID;
  if (g) params.set("GroupId", g);
  if (extra) for (const [k, v] of Object.entries(extra)) params.set(k, v);
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

const authHeaders = () => ({
  Authorization: `Bearer ${key()}`,
  "Content-Type": "application/json",
});

export async function minimaxImage(
  modelId: string,
  p: ImagePayload,
): Promise<BinaryResult> {
  const data = await httpJson<{ data?: { image_urls?: string[] } }>(
    withGroup(`${BASE}/image_generation`),
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({
        model: modelId,
        prompt: p.prompt,
        aspect_ratio: `${p.width}:${p.height}`,
        n: Math.max(1, p.count || 1),
        // 图生图 / 参考图：image-01 通过 image 传入参考图 URL 数组
        ...(p.refImageUrls?.length ? { image: p.refImageUrls } : {}),
      }),
    },
  );
  const url = data.data?.image_urls?.[0];
  if (!url) throw new Error("MiniMax 图片任务无结果");
  const dl = await downloadBuffer(url);
  return {
    kind: "binary",
    data: dl.data,
    mimeType: dl.mimeType || "image/png",
    ext: extFromMime(dl.mimeType, "png"),
    usage: { images: Math.max(1, p.count || 1), width: p.width, height: p.height },
  };
}

export async function minimaxVideo(
  modelId: string,
  p: VideoPayload,
): Promise<BinaryResult> {
  const submit = await httpJson<{ task_id?: string }>(
    withGroup(`${BASE}/video_generation`),
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({
        model: modelId,
        prompt: p.prompt,
        duration: p.seconds,
        ...(p.firstFrameUrl ? { first_frame_image: p.firstFrameUrl } : {}),
      }),
    },
  );
  const taskId = submit.task_id;
  if (!taskId) throw new Error("MiniMax 视频任务提交失败：无 task_id");

  const fileId = await pollUntil<string>(async () => {
    const r = await httpJson<{
      status?: string;
      file_id?: string;
      base_resp?: { status_code?: number; status_msg?: string };
    }>(withGroup(`${BASE}/query/video_generation`, { task_id: taskId }), {
      headers: authHeaders(),
    });
    if (r.status === "Success") return { done: true, value: r.file_id ?? "" };
    if (r.status === "Fail") {
      return { done: true, error: r.base_resp?.status_msg || "生成失败" };
    }
    return { done: false };
  });
  if (!fileId) throw new Error("MiniMax 视频任务无 file_id");

  const fr = await httpJson<{ file?: { download_url?: string } }>(
    withGroup(`${BASE}/file_retrieve`, { file_id: fileId }),
    { headers: authHeaders() },
  );
  const url = fr.file?.download_url;
  if (!url) throw new Error("MiniMax 视频任务无下载地址");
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

export async function minimaxSpeech(
  modelId: string,
  p: AudioPayload,
): Promise<BinaryResult> {
  const text = p.text || p.prompt;
  const data = await httpJson<{ data?: { audio?: string } }>(
    withGroup(`${BASE}/t2a_v2`),
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({
        model: modelId,
        text,
        voice_setting: p.voiceId ? { voice_id: p.voiceId } : {},
        audio_setting: {
          sample_rate: p.sampleRate ?? 32000,
          format: p.format === "wav" ? "wav" : p.format === "ogg_opus" ? "ogg" : "mp3",
        },
      }),
    },
  );
  const hex = data.data?.audio;
  if (!hex) throw new Error("MiniMax 语音任务无结果");
  const ext = p.format === "wav" ? "wav" : p.format === "ogg_opus" ? "ogg" : "mp3";
  return {
    kind: "binary",
    data: Buffer.from(hex, "hex"),
    mimeType: ext === "wav" ? "audio/wav" : ext === "ogg" ? "audio/ogg" : "audio/mpeg",
    ext,
    usage: { chars: text.length },
  };
}

export async function minimaxMusic(
  modelId: string,
  p: AudioPayload,
): Promise<BinaryResult> {
  const text = p.text || p.prompt;
  const submit = await httpJson<{ task_id?: string }>(
    withGroup(`${BASE}/music_generation`),
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ model: modelId, prompt: text }),
    },
  );
  const taskId = submit.task_id;
  if (!taskId) throw new Error("MiniMax 音乐任务提交失败：无 task_id");

  const fileId = await pollUntil<string>(async () => {
    const r = await httpJson<{ status?: string; file_id?: string }>(
      withGroup(`${BASE}/query/music_generation`, { task_id: taskId }),
      { headers: authHeaders() },
    );
    if (r.status === "Success") return { done: true, value: r.file_id ?? "" };
    if (r.status === "Fail") return { done: true, error: "生成失败" };
    return { done: false };
  });
  if (!fileId) throw new Error("MiniMax 音乐任务无 file_id");

  const fr = await httpJson<{ file?: { download_url?: string } }>(
    withGroup(`${BASE}/file_retrieve`, { file_id: fileId }),
    { headers: authHeaders() },
  );
  const url = fr.file?.download_url;
  if (!url) throw new Error("MiniMax 音乐任务无下载地址");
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
