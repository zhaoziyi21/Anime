import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";
import { getModel } from "@/lib/models.config";
import { estimateCostCents, freezeBalance } from "@/lib/billing";
import { resolveBindings, resolveReferences, type CardBindings, type Reference } from "@/lib/consistency";
import type { JobType, Payload } from "@/lib/providers/types";

const bindingsSchema = z.object({
  roleCardIds: z.array(z.string()).optional(),
  sceneCardIds: z.array(z.string()).optional(),
  itemCardIds: z.array(z.string()).optional(),
  styleCardId: z.string().optional(),
});

const referencesSchema = z
  .array(z.object({ id: z.string().min(1), kind: z.enum(["asset", "card"]) }))
  .optional();

const schema = z.object({
  type: z.enum(["TEXT", "IMAGE", "VIDEO", "AUDIO", "VISION"]),
  modelId: z.string().min(1),
  payload: z.record(z.string(), z.unknown()),
  nodeId: z.string().optional(),
  bindings: bindingsSchema.optional(),
  references: referencesSchema,
});

const CAPABILITY_OF: Record<JobType, string> = {
  TEXT: "text",
  IMAGE: "image",
  VIDEO: "video",
  AUDIO: "audio",
  VISION: "vision",
};

export async function POST(req: Request) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError("请求格式错误", 400);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return jsonError("参数错误", 400);

  const { type, modelId, payload, bindings, references } = parsed.data;

  const model = getModel(modelId);
  if (!model) return jsonError("未知模型", 400);
  if (model.capability !== CAPABILITY_OF[type]) {
    return jsonError("模型能力与节点类型不匹配", 400);
  }

  // 多模态文本：图片输入仅允许发送给支持「看图」的文本模型
  const textImageIds = (payload.imageIds as string[] | undefined) ?? [];
  if (type === "TEXT" && textImageIds.length && !model.supportsVision) {
    return jsonError("当前文本模型不支持图片输入，请更换支持视觉的模型或移除图片连线", 400);
  }

  // 一致性：解析绑定的卡 → 文字兜底 + 参考图 + 首帧锁脸
  const resolved = await resolveBindings(user.id, bindings as CardBindings | undefined);
  if (resolved.textPrefix) {
    payload.prompt = `${resolved.textPrefix}\n${String(payload.prompt ?? "")}`;
  }
  if (resolved.refImageUrls.length) {
    const existing = (payload.refImageUrls as string[] | undefined) ?? [];
    payload.refImageUrls = [...existing, ...resolved.refImageUrls];
  }
  if (type === "VIDEO") {
    if (resolved.firstFrameUrl && !payload.firstFrameUrl) payload.firstFrameUrl = resolved.firstFrameUrl;
    if (resolved.firstFrameId && !payload.firstFrameId) payload.firstFrameId = resolved.firstFrameId;
    if (resolved.refImageIds.length) {
      const existing = (payload.refImageIds as string[] | undefined) ?? [];
      payload.refImageIds = [...existing, ...resolved.refImageIds];
    }
  }

  // @ 引用（按 ID 解析）：被引用内容注入 prompt + 参考图/视频/音频
  const refs = await resolveReferences(user.id, references as Reference[] | undefined);
  if (refs.textPrefix) {
    payload.prompt = `${String(payload.prompt ?? "")}\n\n参考素材：\n${refs.textPrefix}`;
  }
  if (refs.refImageUrls.length) {
    const existing = (payload.refImageUrls as string[] | undefined) ?? [];
    payload.refImageUrls = [...existing, ...refs.refImageUrls];
  }
  if (type === "VIDEO") {
    if (refs.refImageIds.length) {
      const existing = (payload.refImageIds as string[] | undefined) ?? [];
      payload.refImageIds = [...existing, ...refs.refImageIds];
    }
    if (refs.refVideoIds.length) {
      const existing = (payload.refVideoIds as string[] | undefined) ?? [];
      payload.refVideoIds = [...existing, ...refs.refVideoIds];
    }
    if (refs.refAudioIds.length) {
      const existing = (payload.refAudioIds as string[] | undefined) ?? [];
      payload.refAudioIds = [...existing, ...refs.refAudioIds];
    }
  }

  // 模型能力校验：参考视频/音频仅支持 Seedance 2.0 系列
  if (type === "VIDEO") {
    const videoIds = (payload.refVideoIds as string[] | undefined) ?? [];
    const audioIds = (payload.refAudioIds as string[] | undefined) ?? [];
    if (videoIds.length && !model.supportsReferenceVideo) {
      return jsonError("当前模型不支持参考视频，请更换模型或移除参考视频", 400);
    }
    if (audioIds.length && !model.supportsReferenceAudio) {
      return jsonError("当前模型不支持参考音频，请更换模型或移除参考音频", 400);
    }
  }

  let costCents: number;
  try {
    costCents = estimateCostCents(modelId, type, payload as Payload);
  } catch (e) {
    return jsonError(e instanceof Error ? e.message : "计费错误", 400);
  }

  // 先建任务，再冻结余额；冻结失败则删除任务并报余额不足。
  const job = await db.job.create({
    data: {
      userId: user.id,
      type,
      modelId,
      payload: JSON.stringify(payload),
      costCents,
    },
  });

  try {
    await freezeBalance(user.id, costCents, job.id, `${model.name} 生成（冻结）`);
  } catch (e) {
    await db.job.delete({ where: { id: job.id } }).catch(() => {});
    return jsonError(e instanceof Error ? e.message : "余额不足", 402);
  }

  return NextResponse.json({
    job: {
      id: job.id,
      status: job.status,
      costCents,
      progress: job.progress,
    },
  });
}
