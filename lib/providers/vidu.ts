import type { VideoPayload, BinaryResult } from "./types";
import { httpJson, pollUntil, downloadBuffer, extFromMime } from "./http";

// 生数 Vidu（参考生视频，适合短剧）。需要 VIDU_API_KEY。
// 端点/字段以 Vidu 开放平台为准，接入时核对。

const BASE = "https://api.vidu.cn/ent/v2";

function key(): string {
  const k = process.env.VIDU_API_KEY;
  if (!k) throw new Error("VIDU_API_KEY 未配置");
  return k;
}

const authHeaders = () => ({
  Authorization: `Token ${key()}`,
  "Content-Type": "application/json",
});

export async function viduVideo(
  modelId: string,
  p: VideoPayload,
): Promise<BinaryResult> {
  const submit = await httpJson<{ id?: string; status?: string }>(`${BASE}/tasks`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      model: modelId,
      input: {
        prompt: p.prompt,
        ...(p.firstFrameUrl ? { images: [p.firstFrameUrl] } : {}),
        duration: p.seconds,
      },
    }),
  });
  const taskId = submit.id;
  if (!taskId) throw new Error("Vidu 视频任务提交失败");

  const url = await pollUntil<string>(async () => {
    const r = await httpJson<{
      status?: string;
      creations?: { url?: string }[];
    }>(`${BASE}/tasks/${taskId}`, { headers: authHeaders() });
    const st = (r.status || "").toLowerCase();
    if (st === "success") {
      const u = r.creations?.[0]?.url;
      if (!u) return { done: true, error: "无结果 URL" };
      return { done: true, value: u };
    }
    if (st === "failed" || st === "cancelled") return { done: true, error: "生成失败" };
    return { done: false };
  });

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
