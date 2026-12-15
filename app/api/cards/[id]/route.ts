import { NextResponse } from "next/server";
import { z } from "zod";
import { AssetKind, CardType } from "@prisma/client";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";
import { MAX_CARD_IMAGES } from "@/lib/cards";
import { deleteFile } from "@/lib/storage";

const MEMBER_ROLE_TYPES: Record<string, CardType> = {
  role: CardType.ROLE,
  item: CardType.ITEM,
  voice: CardType.VOICE,
  style: CardType.STYLE,
  narration: CardType.VOICE,
};

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const { id } = await params;
  const card = await db.card.findFirst({
    where: { id, userId: user.id },
    include: {
      images: { include: { asset: true }, orderBy: { order: "asc" } },
      categories: { include: { category: true } },
      setMembers: {
        include: {
          member: { include: { images: { include: { asset: true } } } },
        },
      },
    },
  });
  if (!card) return jsonError("卡不存在", 404);

  return NextResponse.json({ card: { ...card, data: JSON.parse(card.data) } });
}

const updateSchema = z.object({
  name: z.string().trim().max(64).optional(),
  data: z.record(z.string(), z.unknown()).optional(),
  imageAssetIds: z.array(z.string()).optional(),
  categoryIds: z.array(z.string()).optional(),
  members: z
    .array(z.object({ memberId: z.string(), role: z.string() }))
    .optional(),
});

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const { id } = await params;
  const card = await db.card.findFirst({ where: { id, userId: user.id } });
  if (!card) return jsonError("卡不存在", 404);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError("请求格式错误", 400);
  }
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) return jsonError("参数错误", 400);

  const { name, data, imageAssetIds, categoryIds, members } = parsed.data;

  await db.$transaction(async (tx) => {
    if (name !== undefined || data !== undefined) {
      await tx.card.update({
        where: { id },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(data !== undefined ? { data: JSON.stringify(data) } : {}),
        },
      });
    }
    if (imageAssetIds !== undefined) {
      if (imageAssetIds.length > MAX_CARD_IMAGES)
        throw new Error("图片最多 5 张");
      const ownedImages = await tx.asset.findMany({
        where: {
          id: { in: imageAssetIds },
          userId: user.id,
          kind: AssetKind.IMAGE,
        },
        select: { id: true },
      });
      await tx.cardImage.deleteMany({ where: { cardId: id } });
      await tx.cardImage.createMany({
        data: ownedImages.map((a, i) => ({ cardId: id, assetId: a.id, order: i })),
      });
    }
    if (categoryIds !== undefined) {
      const ownedCategories = await tx.category.findMany({
        where: { id: { in: categoryIds }, userId: user.id },
        select: { id: true },
      });
      await tx.cardCategory.deleteMany({ where: { cardId: id } });
      await tx.cardCategory.createMany({
        data: ownedCategories.map((c) => ({ cardId: id, categoryId: c.id })),
      });
    }
    if (members !== undefined) {
      const roles = Object.keys(MEMBER_ROLE_TYPES);
      const filtered = members.filter(
        (m) => roles.includes(m.role) && m.memberId,
      );
      const ids = [...new Set(filtered.map((m) => m.memberId))];
      const found = await tx.card.findMany({
        where: { id: { in: ids }, userId: user.id },
        select: { id: true, type: true },
      });
      const typeById = new Map(found.map((c) => [c.id, c.type]));
      const valid = filtered.filter(
        (m) => typeById.get(m.memberId) === MEMBER_ROLE_TYPES[m.role],
      );
      await tx.setCardMember.deleteMany({ where: { setCardId: id } });
      await tx.setCardMember.createMany({
        data: valid.map((m) => ({ setCardId: id, memberId: m.memberId, role: m.role })),
      });
    }
  });

  const updated = await db.card.findFirst({
    where: { id },
    include: {
      images: { include: { asset: true }, orderBy: { order: "asc" } },
      categories: { include: { category: true } },
      setMembers: {
        include: {
          member: { include: { images: { include: { asset: true } } } },
        },
      },
    },
  });
  return NextResponse.json({ card: { ...updated, data: JSON.parse(updated!.data) } });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const { id } = await params;
  const card = await db.card.findFirst({
    where: { id, userId: user.id },
    include: { images: { include: { asset: true } } },
  });
  if (!card) return jsonError("卡不存在", 404);

  await db.card.delete({ where: { id } });

  for (const img of card.images) {
    if (img.asset.hidden) {
      await db.asset.delete({ where: { id: img.asset.id } }).catch(() => {});
      await deleteFile(img.asset.path);
    }
  }
  const data = JSON.parse(card.data);
  if (data.recordingAssetId) {
    const rec = await db.asset
      .findFirst({ where: { id: data.recordingAssetId, userId: user.id } })
      .catch(() => null);
    if (rec?.hidden) {
      await db.asset.delete({ where: { id: rec.id } }).catch(() => {});
      await deleteFile(rec.path);
    }
  }

  return NextResponse.json({ ok: true });
}
