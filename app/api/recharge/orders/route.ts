import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";

function genOrderNo(): string {
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `RC${Date.now()}${rand}`;
}

export async function GET() {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const orders = await db.rechargeOrder.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json({ orders });
}

const createSchema = z.object({
  amountCents: z.number().int().min(100).max(5000000),
  method: z.enum(["alipay", "wechat"]),
});

export async function POST(req: Request) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError("请求格式错误", 400);
  }
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return jsonError("参数错误", 400);

  const order = await db.rechargeOrder.create({
    data: {
      userId: user.id,
      orderNo: genOrderNo(),
      amountCents: parsed.data.amountCents,
      method: parsed.data.method,
    },
  });
  return NextResponse.json({ order });
}
