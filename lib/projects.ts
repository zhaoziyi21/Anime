import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";

const TRASH_DAYS = 7;

// 彻底删除回收站中超过 7 天的项目（级联删除画布/节点/边）。
export async function purgeExpiredProjects(userId: string): Promise<number> {
  const cutoff = new Date(Date.now() - TRASH_DAYS * 24 * 60 * 60 * 1000);
  const expired = await db.project.findMany({
    where: { userId, deletedAt: { not: null, lt: cutoff } },
    select: { id: true },
  });
  if (expired.length) {
    await db.project.deleteMany({
      where: { id: { in: expired.map((p) => p.id) } },
    });
  }
  return expired.length;
}

// 复制项目（深拷贝画布/节点/边，重映射节点 ID 保证连线正确）。
export async function duplicateProject(userId: string, projectId: string) {
  const src = await db.project.findFirst({
    where: { id: projectId, userId },
    include: {
      canvases: {
        orderBy: { order: "asc" },
        include: { nodes: true, edges: true },
      },
    },
  });
  if (!src) throw new Error("项目不存在");

  const nodeIdMap = new Map<string, string>();
  for (const c of src.canvases) {
    for (const n of c.nodes) nodeIdMap.set(n.id, randomUUID());
  }

  const copy = await db.project.create({
    data: {
      userId,
      name: `${src.name} 副本`,
      description: src.description,
      coverAssetId: src.coverAssetId,
      canvases: {
        create: src.canvases.map((c) => ({
          name: c.name,
          order: c.order,
          nodes: {
            create: c.nodes.map((n) => ({
              id: nodeIdMap.get(n.id)!,
              type: n.type,
              positionX: n.positionX,
              positionY: n.positionY,
              data: n.data,
            })),
          },
          edges: {
            create: c.edges.map((e) => ({
              source: nodeIdMap.get(e.source) ?? e.source,
              target: nodeIdMap.get(e.target) ?? e.target,
            })),
          },
        })),
      },
    },
    include: { canvases: { orderBy: { order: "asc" } } },
  });

  return copy;
}
