import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin, jsonError } from "@/lib/api";

export async function GET(req: Request) {
  const admin = await requireAdmin();
  if (!admin) return jsonError("无权限", 403);

  const status = new URL(req.url).searchParams.get("status") || undefined;
  const orders = await db.rechargeOrder.findMany({
    where: status ? { status } : undefined,
    orderBy: { createdAt: "desc" },
    include: { user: { select: { id: true, account: true } } },
    take: 100,
  });
  return NextResponse.json({ orders });
}
