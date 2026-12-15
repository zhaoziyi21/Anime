import { NextResponse } from "next/server";
import { requireUser, jsonError } from "@/lib/api";
import { duplicateProject } from "@/lib/projects";

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const { id } = await params;
  try {
    const project = await duplicateProject(user.id, id);
    return NextResponse.json({ project });
  } catch (e) {
    return jsonError(e instanceof Error ? e.message : "复制失败", 404);
  }
}
