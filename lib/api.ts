import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";

export type AuthedUser = {
  id: string;
  account: string;
  role: "USER" | "ADMIN";
  balanceCents: number;
};

export async function requireUser(): Promise<AuthedUser | null> {
  const session = await getSession();
  if (!session) return null;
  const user = await db.user.findUnique({
    where: { id: session.userId },
    select: { id: true, account: true, role: true, balanceCents: true },
  });
  if (!user) return null;
  return user;
}

export function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function requireAdmin(): Promise<AuthedUser | null> {
  const user = await requireUser();
  if (!user || user.role !== "ADMIN") return null;
  return user;
}
