import { NextResponse } from "next/server";
import { JobStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";
import { unfreezeBalance } from "@/lib/billing";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const { id } = await params;
  const job = await db.job.findFirst({ where: { id, userId: user.id } });
  if (!job) return jsonError("任务不存在", 404);

  return NextResponse.json({
    job: {
      id: job.id,
      type: job.type,
      modelId: job.modelId,
      status: job.status,
      progress: job.progress,
      costCents: job.costCents,
      error: job.error,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
      result: job.result ? JSON.parse(job.result) : null,
      usage: job.usage ? JSON.parse(job.usage) : null,
    },
  });
}

// 取消排队中的任务并返还冻结金额（运行中不可取消）。
export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const { id } = await params;
  const job = await db.job.findFirst({ where: { id, userId: user.id } });
  if (!job) return jsonError("任务不存在", 404);

  if (job.status !== JobStatus.QUEUED) {
    return jsonError("仅排队中的任务可取消", 400);
  }

  await db.job.update({ where: { id }, data: { status: JobStatus.CANCELLED } });
  await unfreezeBalance(user.id, job.id, job.costCents);

  return NextResponse.json({ ok: true });
}
