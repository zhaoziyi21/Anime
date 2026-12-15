import { SignJWT } from "jose";
import type { ImagePayload, VideoPayload, BinaryResult } from "./types";
import { httpJson, pollUntil, downloadBuffer, extFromMime } from "./http";

// 快手可灵：Kling Image / Kling Video（文生/图生/首尾帧）。
// 需要 KLING_API_KEY（AccessKey）+ KLING_SECRET_KEY（SecretKey，用于 JWT 签名）。
// 端点/字段以可灵开放平台为准，接入时核对。

const BASE = "https://api-beijing.klingai.com/v1";

function creds(): { ak: string; sk?: string } {
  const ak = process.env.KLING_API_KEY;
  if (!ak) throw new Error("KLING_API_KEY 未配置");
  return { ak, sk: process.env.KLING_SECRET_KEY };
}

async function authHeaders(): Promise<Record<string, string>> {
  const { ak, sk } = creds();
  const bearer = sk
    ? await new SignJWT({})
        .setProtectedHeader({ alg: "HS256" })
        .setIssuer(ak)
        .setIssuedAt(Math.floor(Date.now() / 1000) - 5)
        .setExpirationTime(Math.floor(Date.now() / 1000) + 1800)
        .sign(new TextEncoder().encode(sk))
    : ak;
  return {
    Authorization: `Bearer ${bearer}`,
    "Content-Type": "application/json",
  };
}

export async function klingImage(
  modelId: string,
  p: ImagePayload,
): Promise<BinaryResult> {
  const h = await authHeaders();
  const submit = await httpJson<{
    code?: number;
    message?: string;
    data?: { task_id?: string };
  }>(`${BASE}/images/generations`, {
    method: "POST",
    headers: h,
    body: JSON.stringify({
      model_name: modelId,
      prompt: p.prompt,
      n: Math.max(1, p.count || 1),
      aspect_ratio: `${p.width}:${p.height}`,
      // 图生图 / 参考图：Kling Image 通过 image 传入参考图 URL 数组
      ...(p.refImageUrls?.length ? { image: p.refImageUrls } : {}),
    }),
  });
  if (submit.code && submit.code !== 0) {
    throw new Error(submit.message || `可灵错误 ${submit.code}`);
  }
  const taskId = submit.data?.task_id;
  if (!taskId) throw new Error("可灵图片任务提交失败");

  const url = await pollUntil<string>(async () => {
    const r = await httpJson<{
      code?: number;
      data?: { task_status?: string; task_result?: { images?: { url?: string }[] } };
    }>(`${BASE}/images/generations/${taskId}`, { headers: h });
    const st = r.data?.task_status;
    if (st === "succeed") {
      const u = r.data?.task_result?.images?.[0]?.url;
      if (!u) return { done: true, error: "无结果 URL" };
      return { done: true, value: u };
    }
    if (st === "failed") return { done: true, error: "生成失败" };
    return { done: false };
  });

  const dl = await downloadBuffer(url);
  return {
    kind: "binary",
    data: dl.data,
    mimeType: dl.mimeType || "image/png",
    ext: extFromMime(dl.mimeType, "png"),
    usage: { images: Math.max(1, p.count || 1), width: p.width, height: p.height },
    vendorTaskId: taskId,
  };
}

export async function klingVideo(
  modelId: string,
  p: VideoPayload,
): Promise<BinaryResult> {
  const h = await authHeaders();
  const isI2V = !!p.firstFrameUrl;
  const route = isI2V ? "image2video" : "text2video";
  const submit = await httpJson<{
    code?: number;
    message?: string;
    data?: { task_id?: string };
  }>(`${BASE}/videos/${route}`, {
    method: "POST",
    headers: h,
    body: JSON.stringify({
      model_name: modelId,
      prompt: p.prompt,
      duration: String(p.seconds),
      ...(isI2V ? { image: p.firstFrameUrl } : {}),
      ...(p.lastFrameUrl ? { image_tail: p.lastFrameUrl } : {}),
      ...(p.ratio ? { aspect_ratio: p.ratio } : {}),
    }),
  });
  if (submit.code && submit.code !== 0) {
    throw new Error(submit.message || `可灵错误 ${submit.code}`);
  }
  const taskId = submit.data?.task_id;
  if (!taskId) throw new Error("可灵视频任务提交失败");

  const url = await pollUntil<string>(async () => {
    const r = await httpJson<{
      code?: number;
      data?: { task_status?: string; task_result?: { videos?: { url?: string }[] } };
    }>(`${BASE}/videos/${route}/${taskId}`, { headers: h });
    const st = r.data?.task_status;
    if (st === "succeed") {
      const u = r.data?.task_result?.videos?.[0]?.url;
      if (!u) return { done: true, error: "无结果 URL" };
      return { done: true, value: u };
    }
    if (st === "failed") return { done: true, error: "生成失败" };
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
