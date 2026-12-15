import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";

export async function GET() {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const works = await db.work.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    include: {
      user: { select: { account: true } },
      _count: { select: { favorites: true } },
    },
  });
  return NextResponse.json({ works });
}
