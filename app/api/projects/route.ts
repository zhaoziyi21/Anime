import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";
import { purgeExpiredProjects } from "@/lib/projects";

export async function GET(req: Request) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const trashed = new URL(req.url).searchParams.get("trashed") === "1";

  if (trashed) {
    await purgeExpiredProjects(user.id);
    const projects = await db.project.findMany({
      where: { userId: user.id, deletedAt: { not: null } },
      orderBy: { deletedAt: "desc" },
      include: {
        canvases: {
          orderBy: { order: "asc" },
          select: { id: true, name: true },
        },
      },
    });
    return NextResponse.json({ projects });
  }

  const folderId = new URL(req.url).searchParams.get("folderId") ?? "";
  const folderWhere: Record<string, unknown> =
    folderId === "none" ? { folderId: null } : folderId ? { folderId } : {};

  const projects = await db.project.findMany({
    where: { userId: user.id, deletedAt: null, ...folderWhere },
    orderBy: { updatedAt: "desc" },
    include: {
      canvases: {
        orderBy: { order: "asc" },
        select: { id: true, name: true, updatedAt: true },
      },
    },
  });

  return NextResponse.json({ projects });
}

const createSchema = z.object({
  name: z.string().trim().min(1, "请输入项目名称").max(64, "名称最多 64 字"),
  description: z.string().trim().max(500).default(""),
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

  const project = await db.project.create({
    data: {
      userId: user.id,
      name: parsed.data.name,
      description: parsed.data.description,
      canvases: { create: [{ name: "画布 1", order: 0 }] },
    },
    include: { canvases: { orderBy: { order: "asc" } } },
  });

  return NextResponse.json({ project });
}
