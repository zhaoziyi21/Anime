import { NextResponse } from "next/server";
import { jsonError, requireAdmin } from "@/lib/api";
import { extOf } from "@/lib/files";
import {
  PAY_QR_MAX_BYTES,
  isPayMethod,
  payQrExtAllowed,
  payQrLooksValid,
  payQrState,
  removePayQr,
  savePayQr,
} from "@/lib/payqr";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const admin = await requireAdmin();
  if (!admin) return jsonError("无权限", 403);
  return NextResponse.json({ qr: await payQrState() });
}

// 上传/替换某一种收款码：multipart，字段 method + file。
export async function POST(req: Request) {
  const admin = await requireAdmin();
  if (!admin) return jsonError("无权限", 403);

  const form = await req.formData();
  const methodRaw = form.get("method");
  const file = form.get("file");
  if (typeof methodRaw !== "string" || !isPayMethod(methodRaw)) {
    return jsonError("收款方式不正确", 400);
  }
  if (!(file instanceof File)) return jsonError("缺少收款码图片", 400);

  const ext = extOf(file.name);
  if (!payQrExtAllowed(ext)) return jsonError("仅支持 png / jpg / jpeg / webp 图片", 400);
  if (file.size > PAY_QR_MAX_BYTES) return jsonError("图片不能超过 5MB", 400);

  const buffer = Buffer.from(await file.arrayBuffer());
  if (!payQrLooksValid(ext, buffer)) {
    return jsonError("文件不是有效的图片", 400);
  }
  try {
    await savePayQr(methodRaw, buffer, ext);
  } catch {
    return jsonError("收款码保存失败", 500);
  }

  return NextResponse.json({ qr: await payQrState() });
}

// 删除某一种收款码：DELETE ?method=alipay。
export async function DELETE(req: Request) {
  const admin = await requireAdmin();
  if (!admin) return jsonError("无权限", 403);

  const method = new URL(req.url).searchParams.get("method") ?? "";
  if (!isPayMethod(method)) return jsonError("收款方式不正确", 400);

  await removePayQr(method);
  return NextResponse.json({ qr: await payQrState() });
}
