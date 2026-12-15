import { db } from "@/lib/db";
import { getModel } from "@/lib/models.config";
import type {
  JobType,
  Payload,
  TextPayload,
  ImagePayload,
  VideoPayload,
  AudioPayload,
} from "@/lib/providers/types";

// 估算本次生成的最大扣费（提交时冻结）。单位：分。
export function estimateCostCents(modelId: string, type: JobType, payload: Payload): number {
  const model = getModel(modelId);
  if (!model) throw new Error("未知模型");

  switch (type) {
    case "TEXT": {
      const p = payload as TextPayload;
      const tokens = Math.ceil(p.prompt.length / 4) + (p.maxTokens ?? 1024);
      const price = model.pricing.text?.perKTokenCents ?? 0;
      return Math.max(1, Math.ceil((tokens / 1000) * price));
    }
    case "IMAGE": {
      const p = payload as ImagePayload;
      return (model.pricing.image?.perImageCents ?? 0) * (p.count || 1);
    }
    case "VIDEO": {
      const p = payload as VideoPayload;
      return Math.max(1, Math.ceil((model.pricing.video?.perSecondCents ?? 0) * (p.seconds || 5)));
    }
    case "AUDIO": {
      const p = payload as AudioPayload;
      const chars = (p.text || p.prompt || "").length || 100;
      return Math.max(1, Math.ceil((model.pricing.audio?.perKCharCents ?? 0) * (chars / 1000)));
    }
    case "VISION": {
      return model.pricing.vision?.perImageCents ?? 1;
    }
  }
}

// 根据厂商返回的 usage 计算实际扣费。单位：分。
export function costFromUsage(
  modelId: string,
  type: JobType,
  usage: Record<string, number>,
): number {
  const model = getModel(modelId);
  if (!model) return 0;
  switch (type) {
    case "TEXT": {
      const tokens = (usage.promptTokens || 0) + (usage.completionTokens || 0);
      return Math.ceil((tokens / 1000) * (model.pricing.text?.perKTokenCents ?? 0));
    }
    case "IMAGE":
      return (model.pricing.image?.perImageCents ?? 0) * (usage.images || 1);
    case "VIDEO":
      return Math.ceil((model.pricing.video?.perSecondCents ?? 0) * (usage.seconds || 0));
    case "AUDIO":
      return Math.ceil((model.pricing.audio?.perKCharCents ?? 0) * ((usage.chars || 0) / 1000));
    case "VISION":
      return (model.pricing.vision?.perImageCents ?? 0) * (usage.images || 1);
  }
}

// 冻结余额（提交时调用）。余额不足抛错。
export async function freezeBalance(
  userId: string,
  amountCents: number,
  jobId: string,
  remark: string,
) {
  return db.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId } });
    if (!user) throw new Error("用户不存在");
    if (user.balanceCents < amountCents) throw new Error("余额不足");
    const updated = await tx.user.update({
      where: { id: userId },
      data: {
        balanceCents: { decrement: amountCents },
        frozenCents: { increment: amountCents },
      },
    });
    await tx.transaction.create({
      data: {
        userId,
        kind: "FREEZE",
        amountCents: -amountCents,
        balanceCents: updated.balanceCents,
        jobId,
        remark,
      },
    });
  });
}

// 结算（成功时调用）：解冻并按实际用量扣费，差额退还或补扣。
export async function settleBalance(
  userId: string,
  jobId: string,
  frozenCents: number,
  actualCents: number,
) {
  return db.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId } });
    if (!user) return;
    const delta = frozenCents - actualCents; // >0 退还，<0 补扣
    const updated = await tx.user.update({
      where: { id: userId },
      data: {
        frozenCents: { decrement: frozenCents },
        balanceCents: { increment: delta },
      },
    });
    await tx.transaction.create({
      data: {
        userId,
        kind: "SETTLE",
        amountCents: -actualCents,
        balanceCents: updated.balanceCents,
        jobId,
        remark: "生成扣费（按实际用量）",
      },
    });
  });
}

// 解冻（失败时调用）：全额返还冻结金额。
export async function unfreezeBalance(
  userId: string,
  jobId: string,
  frozenCents: number,
) {
  return db.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId } });
    if (!user) return;
    const updated = await tx.user.update({
      where: { id: userId },
      data: {
        frozenCents: { decrement: frozenCents },
        balanceCents: { increment: frozenCents },
      },
    });
    await tx.transaction.create({
      data: {
        userId,
        kind: "UNFREEZE",
        amountCents: frozenCents,
        balanceCents: updated.balanceCents,
        jobId,
        remark: "生成失败返还",
      },
    });
  });
}
