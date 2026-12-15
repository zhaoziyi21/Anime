import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";
import { detectFile, MAX_FILE_SIZE } from "@/lib/files";
import { newStoragePath, saveFile } from "@/lib/storage";

// 用户支付后填写/上传转账信息
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const { id } = await params;
  const order = await db.rechargeOrder.findFirst({
    where: { id, userId: user.id },
  });
  if (!order) return jsonError("订单不存在", 404);
  if (order.status !== "PENDING") return jsonError("订单状态不可修改", 400);

  const form = await req.formData();
  const remark = String(form.get("remark") ?? "").slice(0, 200);
  const file = form.get("voucher");

  let voucherAssetId: string | null = order.voucherAssetId;
  if (file instanceof File && file.size > 0) {
    const info = detectFile(file.name);
    if (!info) return jsonError("凭证仅支持图片格式", 400);
    if (file.size > MAX_FILE_SIZE) return jsonError("凭证文件过大", 400);
    const buffer = Buffer.from(await file.arrayBuffer());
    const relPath = newStoragePath(user.id, info.ext);
    await saveFile(relPath, buffer);
    const asset = await db.asset.create({
      data: {
        userId: user.id,
        name: `凭证_${order.orderNo}.${info.ext}`,
        mimeType: info.mime,
        kind: info.kind,
        ext: info.ext,
        size: file.size,
        path: relPath,
        hidden: true,
      },
    });
    voucherAssetId = asset.id;
  }

  const updated = await db.rechargeOrder.update({
    where: { id },
    data: { remark: remark || undefined, voucherAssetId },
  });
  return NextResponse.json({ order: updated });
}
