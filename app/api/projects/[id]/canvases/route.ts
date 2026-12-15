import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";

const createSchema = z.object({
  name: z.string().trim().min(1).max(64).default("新画布"),
});

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const { id } = await params;
  const project = await db.project.findFirst({ where: { id, userId: user.id } });
  if (!project) return jsonError("项目不存在", 404);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const parsed = createSchema.safeParse(body);
  const name = parsed.success ? parsed.data.name : "新画布";

  const count = await db.canvas.count({ where: { projectId: id } });
  const canvas = await db.canvas.create({
    data: { projectId: id, name, order: count },
  });
  return NextResponse.json({ canvas });
}
