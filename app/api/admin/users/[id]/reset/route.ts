import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAdmin, jsonError } from "@/lib/api";
import { hashPassword } from "@/lib/password";

const schema = z.object({
  password: z.string().min(8, "密码至少 8 位").max(128),
});

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const admin = await requireAdmin();
  if (!admin) return jsonError("无权限", 403);

  const { id } = await params;
  const user = await db.user.findUnique({ where: { id } });
  if (!user) return jsonError("用户不存在", 404);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError("请求格式错误", 400);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return jsonError(parsed.error.issues[0]?.message ?? "参数错误", 400);

  await db.user.update({
    where: { id },
    data: { passwordHash: await hashPassword(parsed.data.password) },
  });
  return NextResponse.json({ ok: true });
}
