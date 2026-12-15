import { NextResponse } from "next/server";
import { requireUser, jsonError } from "@/lib/api";
import { listTemplates } from "@/lib/templates";

export async function GET() {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const templates = await listTemplates();
  return NextResponse.json({ templates });
}
