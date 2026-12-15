import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin, jsonError } from "@/lib/api";

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const admin = await requireAdmin();
  if (!admin) return jsonError("无权限", 403);

  const { id } = await params;
  const order = await db.rechargeOrder.findUnique({ where: { id } });
  if (!order) return jsonError("订单不存在", 404);
  if (order.status !== "PENDING") return jsonError("订单已处理", 400);

  await db.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: order.userId },
      data: { balanceCents: { increment: order.amountCents } },
    });
    await tx.transaction.create({
      data: {
        userId: order.userId,
        kind: "RECHARGE",
        amountCents: order.amountCents,
        balanceCents: user.balanceCents,
        jobId: null,
        remark: `充值入账 ${order.orderNo}`,
      },
    });
    await tx.rechargeOrder.update({
      where: { id },
      data: { status: "PAID", confirmedAt: new Date() },
    });
  });

  return NextResponse.json({ ok: true });
}
