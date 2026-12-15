import { readFile } from "node:fs/promises";
import { absPath } from "@/lib/storage";
import { findPayQr, isPayMethod } from "@/lib/payqr";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 公开读取商家收款码图片（充值页扫码用，无需登录）。
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ method: string }> },
) {
  const { method } = await params;
  if (!isPayMethod(method)) {
    return new Response("Not found", { status: 404 });
  }

  const file = await findPayQr(method);
  if (!file) return new Response("Not found", { status: 404 });

  const data = await readFile(absPath(file.relPath)).catch(() => null);
  if (!data) return new Response("Not found", { status: 404 });

  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": file.mime,
      "Content-Length": String(data.length),
      "Cache-Control": "public, max-age=0, must-revalidate",
    },
  });
}
