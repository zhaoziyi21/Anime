import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";

export async function GET() {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const me = await db.user.findUnique({
    where: { id: user.id },
    select: { balanceCents: true },
  });
  const jobs = await db.job.findMany({
    where: { userId: user.id, status: "SUCCESS" },
    select: { modelId: true, type: true, costCents: true, usage: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });

  const totalConsumed = jobs.reduce((s, j) => s + j.costCents, 0);

  // 七天消耗曲线
  const days: { date: string; total: number }[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    d.setHours(0, 0, 0, 0);
    const next = new Date(d);
    next.setDate(d.getDate() + 1);
    const total = jobs
      .filter((j) => j.createdAt >= d && j.createdAt < next)
      .reduce((s, j) => s + j.costCents, 0);
    days.push({ date: d.toISOString().slice(0, 10), total });
  }

  // 各模型消耗
  const byModel: Record<string, number> = {};
  for (const j of jobs) byModel[j.modelId] = (byModel[j.modelId] ?? 0) + j.costCents;
  const modelBars = Object.entries(byModel)
    .map(([modelId, total]) => ({ modelId, total }))
    .sort((a, b) => b.total - a.total);

  const details = jobs.slice(0, 100).map((j) => ({
    modelId: j.modelId,
    type: j.type,
    costCents: j.costCents,
    usage: j.usage ? JSON.parse(j.usage) : null,
    createdAt: j.createdAt,
  }));

  return NextResponse.json({
    balanceCents: me?.balanceCents ?? 0,
    totalConsumed,
    days,
    modelBars,
    details,
  });
}
