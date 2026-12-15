import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { createSessionToken, SESSION_COOKIE } from "@/lib/auth";
import { registerSchema } from "@/lib/validation";

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "参数错误" },
      { status: 400 },
    );
  }

  const { account, password } = parsed.data;
  const email = parsed.data.email || undefined;

  const exists = await db.user.findFirst({
    where: {
      OR: [{ account }, ...(email ? [{ email }] : [])],
    },
  });
  if (exists) {
    return NextResponse.json(
      { error: "账号或邮箱已被注册" },
      { status: 409 },
    );
  }

  const user = await db.user.create({
    data: {
      account,
      email: email || null,
      passwordHash: await hashPassword(password),
    },
  });

  const token = await createSessionToken({
    userId: user.id,
    account: user.account,
    role: user.role,
  });

  const res = NextResponse.json({
    ok: true,
    user: { id: user.id, account: user.account, role: user.role },
  });
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
  return res;
}
