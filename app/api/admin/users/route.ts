import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin, jsonError } from "@/lib/api";

export async function GET() {
  const admin = await requireAdmin();
  if (!admin) return jsonError("无权限", 403);

  const users = await db.user.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      account: true,
      email: true,
      role: true,
      balanceCents: true,
      frozenCents: true,
      createdAt: true,
      _count: { select: { jobs: true, works: true } },
    },
    take: 200,
  });
  return NextResponse.json({ users });
}
