import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";
import { NODE_TYPES, type NodeType } from "@/lib/nodeTypes";
import { isConnectable } from "@/lib/nodePorts";

const nodeSchema = z.object({
  id: z.string().min(1),
  type: z.enum(NODE_TYPES),
  position: z.object({ x: z.number(), y: z.number() }),
  data: z.record(z.string(), z.unknown()).default({}),
});

const edgeSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  data: z.record(z.string(), z.unknown()).optional().default({}),
});

const stateSchema = z.object({
  nodes: z.array(nodeSchema).default([]),
  edges: z.array(edgeSchema).default([]),
});

export async function PUT(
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
  const parsed = stateSchema.safeParse(body);
  if (!parsed.success) return jsonError("画布状态格式错误", 400);

  const { nodes, edges } = parsed.data;

  // 节点引用一致性：边只保留两端节点都存在、且端口类型兼容的
  const nodeIds = new Set(nodes.map((n) => n.id));
  const typeById = new Map(nodes.map((n) => [n.id, n.type as NodeType]));
  const validEdges = edges.filter((e) => {
    if (!nodeIds.has(e.source) || !nodeIds.has(e.target)) return false;
    const st = typeById.get(e.source);
    const tt = typeById.get(e.target);
    const port = (e.data?.targetPort as string | undefined) ?? "";
    return !!st && !!tt && isConnectable(st, tt, port);
  });

  // 删旧 + 建新放在同一事务内，避免中途失败导致画布被清空
  await db.$transaction(async (tx) => {
    await tx.canvasNode.deleteMany({ where: { canvasId: id } });
    await tx.canvasEdge.deleteMany({ where: { canvasId: id } });

    if (nodes.length) {
      await tx.canvasNode.createMany({
        data: nodes.map((n) => ({
          id: n.id,
          canvasId: id,
          type: n.type,
          positionX: n.position.x,
          positionY: n.position.y,
          data: JSON.stringify(n.data ?? {}),
        })),
      });
    }
    if (validEdges.length) {
      await tx.canvasEdge.createMany({
        data: validEdges.map((e) => ({
          id: e.id,
          canvasId: id,
          source: e.source,
          target: e.target,
          data: JSON.stringify(e.data ?? {}),
        })),
      });
    }
  });

  return NextResponse.json({ ok: true, savedAt: new Date().toISOString() });
}
