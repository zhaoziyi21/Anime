import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const { id } = await params;
  const canvas = await db.canvas.findFirst({
    where: { id, project: { userId: user.id } },
    include: {
      nodes: true,
      edges: true,
      project: { select: { id: true, name: true } },
    },
  });
  if (!canvas) return jsonError("画布不存在", 404);

  return NextResponse.json({
    canvas: {
      id: canvas.id,
      name: canvas.name,
      projectId: canvas.projectId,
      project: canvas.project,
    },
    nodes: canvas.nodes.map((n) => ({
      id: n.id,
      type: n.type,
      position: { x: n.positionX, y: n.positionY },
      data: JSON.parse(n.data),
    })),
    edges: canvas.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      data: e.data ? (JSON.parse(e.data) as Record<string, unknown>) : {},
    })),
  });
}

const renameSchema = z.object({
  name: z.string().trim().min(1).max(64),
});

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const { id } = await params;
  const canvas = await db.canvas.findFirst({
    where: { id, project: { userId: user.id } },
  });
  if (!canvas) return jsonError("画布不存在", 404);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError("请求格式错误", 400);
  }
  const parsed = renameSchema.safeParse(body);
  if (!parsed.success) return jsonError("参数错误", 400);

  const updated = await db.canvas.update({
    where: { id },
    data: { name: parsed.data.name },
  });
  return NextResponse.json({ canvas: updated });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const { id } = await params;
  const canvas = await db.canvas.findFirst({
    where: { id, project: { userId: user.id } },
    include: { project: { include: { canvases: true } } },
  });
  if (!canvas) return jsonError("画布不存在", 404);

  if (canvas.project.canvases.length <= 1) {
    return jsonError("项目至少保留一个画布", 400);
  }

  await db.canvas.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
