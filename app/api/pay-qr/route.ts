import { NextResponse } from "next/server";
import { payQrState } from "@/lib/payqr";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 供充值页读取商家收款码是否已上传（图片本身由 /api/pay-qr/[method] 提供）。
export async function GET() {
  return NextResponse.json(
    { qr: await payQrState() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
