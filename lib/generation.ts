import { AssetKind, JobStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { runProvider } from "@/lib/providers";
import { settleBalance, unfreezeBalance, costFromUsage } from "@/lib/billing";
import { newStoragePath, saveFile } from "@/lib/storage";
import type { JobType, Payload } from "@/lib/providers/types";

const MAX_RETRY = 3;

// 处理单个任务：领取 → 调用 provider → 落盘结果 → 结算计费。
// 返回 true 表示本次有处理（无论最终成败）。
export async function processJob(jobId: string): Promise<boolean> {
  const claimed = await db.job.updateMany({
    where: { id: jobId, status: JobStatus.QUEUED },
    data: { status: JobStatus.RUNNING, claimedAt: new Date(), progress: 10 },
  });
  if (claimed.count === 0) return false;

  const job = await db.job.findUnique({ where: { id: jobId } });
  if (!job) return false;

  // 运行中持续推进进度条（异步视频/长任务等待厂商结果期间不再停留在固定值）
  let progressTimer: ReturnType<typeof setInterval> | null = null;
  try {
    progressTimer = setInterval(() => {
      void (async () => {
        try {
          const cur = await db.job.findUnique({
            where: { id: jobId },
            select: { progress: true, status: true },
          });
          if (!cur || cur.status !== JobStatus.RUNNING) return;
          if (cur.progress < 79) {
            await db.job.update({
              where: { id: jobId },
              data: { progress: Math.min(79, cur.progress + 3) },
            });
          }
        } catch {
          // 忽略进度更新失败，不影响主流程
        }
      })();
    }, 1500);

    const payload = JSON.parse(job.payload) as Payload;
    const result = await runProvider(job.modelId, job.type as JobType, payload);
    await db.job.update({ where: { id: jobId }, data: { progress: 80 } });

    let resultJson: Record<string, unknown>;
    if (result.kind === "text") {
      let text = result.text;
      // 文本 AI 标识：文末注明（分镜 JSON 模式不追加，避免破坏 JSON）
      try {
        const p = JSON.parse(job.payload) as { jsonMode?: boolean };
        if (!p.jsonMode) text = `${text}\n\n（本内容由 AI 生成）`;
      } catch {
        // ignore
      }
      resultJson = { text, usage: result.usage };
    } else {
      const kind = job.type === "IMAGE"
        ? AssetKind.IMAGE
        : job.type === "VIDEO"
          ? AssetKind.VIDEO
          : AssetKind.AUDIO;
      const relPath = newStoragePath(job.userId, result.ext);
      await saveFile(relPath, result.data);
      const asset = await db.asset.create({
        data: {
          userId: job.userId,
          name: `${job.type.toLowerCase()}_${job.id.slice(0, 8)}.${result.ext}`,
          mimeType: result.mimeType,
          kind,
          ext: result.ext,
          size: result.data.length,
          path: relPath,
          hidden: true,
        },
      });
      resultJson = { assetId: asset.id, usage: result.usage };
    }

    const actual = costFromUsage(job.modelId, job.type as JobType, result.usage);
    await settleBalance(job.userId, job.id, job.costCents, actual);

    await db.job.update({
      where: { id: jobId },
      data: {
        status: JobStatus.SUCCESS,
        result: JSON.stringify(resultJson),
        usage: JSON.stringify(result.usage),
        costCents: actual,
        progress: 100,
        ...(result.vendorTaskId ? { vendorTaskId: result.vendorTaskId } : {}),
      },
    });
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "生成失败";
    // 费用兜底：视频为异步厂商任务，失败不自动重试（避免重复提交导致重复扣费），
    // 由用户手动重试；其余类型（同步调用，重试不重复计费）按 MAX_RETRY 退避。
    const maxRetry = job.type === "VIDEO" ? 0 : MAX_RETRY;
    const retry = job.retryCount < maxRetry;
    await db.job.update({
      where: { id: jobId },
      data: {
        status: retry ? JobStatus.QUEUED : JobStatus.FAILED,
        error: msg,
        retryCount: { increment: 1 },
        progress: 0,
        claimedAt: null,
      },
    });
    if (!retry) {
      await unfreezeBalance(job.userId, job.id, job.costCents).catch(() => {});
    }
    return true;
  } finally {
    if (progressTimer) clearInterval(progressTimer);
  }
}
