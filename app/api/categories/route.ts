import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";

export async function GET() {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const categories = await db.category.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "asc" },
  });
  return NextResponse.json({ categories });
}

const createSchema = z.object({
  name: z.string().trim().min(1, "分类名不能为空").max(32, "分类名最多 32 字"),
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
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? "参数错误", 400);
  }

  const category = await db.category.create({
    data: { userId: user.id, name: parsed.data.name },
  });
  return NextResponse.json({ category });
}
