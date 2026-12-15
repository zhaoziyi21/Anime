import { NextResponse } from "next/server";
import { z } from "zod";
import { CardType, AssetKind } from "@prisma/client";
import { db } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/api";
import { MAX_CARD_IMAGES } from "@/lib/cards";

// 设定卡成员 role → 期望的卡类型
const MEMBER_ROLE_TYPES: Record<string, CardType> = {
  role: CardType.ROLE,
  item: CardType.ITEM,
  voice: CardType.VOICE,
  style: CardType.STYLE,
  narration: CardType.VOICE,
};

export async function GET(req: Request) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  const type = new URL(req.url).searchParams.get("type") || undefined;
  const where: Record<string, unknown> = { userId: user.id };
  if (type && (Object.values(CardType) as string[]).includes(type)) {
    where.type = type;
  }

  const cards = await db.card.findMany({
    where,
    orderBy: { updatedAt: "desc" },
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

  return NextResponse.json({
    cards: cards.map((c) => ({ ...c, data: JSON.parse(c.data) })),
  });
}

const createSchema = z.object({
  type: z.nativeEnum(CardType),
  name: z.string().trim().max(64).default(""),
  data: z.record(z.string(), z.unknown()).default({}),
  imageAssetIds: z.array(z.string()).default([]),
  categoryIds: z.array(z.string()).default([]),
  members: z
    .array(z.object({ memberId: z.string(), role: z.string() }))
    .default([]),
});

export async function POST(req: Request) {
  const user = await requireUser();
  if (!user) return jsonError("未登录", 401);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError("请求格式错误", 400);
  }
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return jsonError("参数错误", 400);

  const { type, name, data, imageAssetIds, categoryIds, members } = parsed.data;
  if (imageAssetIds.length > MAX_CARD_IMAGES)
    return jsonError(`图片最多 ${MAX_CARD_IMAGES} 张`, 400);

  const ownedImages = await db.asset.findMany({
    where: { id: { in: imageAssetIds }, userId: user.id, kind: AssetKind.IMAGE },
    select: { id: true },
  });
  const ownedCategories = await db.category.findMany({
    where: { id: { in: categoryIds }, userId: user.id },
    select: { id: true },
  });

  // 校验设定卡成员
  const validMembers = await resolveMembers(user.id, members);

  const card = await db.card.create({
    data: {
      userId: user.id,
      type,
      name: name || "未命名",
      data: JSON.stringify(data),
      images: {
        create: ownedImages.map((a, i) => ({ assetId: a.id, order: i })),
      },
      categories: {
        create: ownedCategories.map((c) => ({ categoryId: c.id })),
      },
      setMembers: {
        create: validMembers.map((m) => ({
          memberId: m.memberId,
          role: m.role,
        })),
      },
    },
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

  return NextResponse.json({ card: { ...card, data: JSON.parse(card.data) } });
}

async function resolveMembers(
  userId: string,
  members: { memberId: string; role: string }[],
): Promise<{ memberId: string; role: string }[]> {
  const roles = Object.keys(MEMBER_ROLE_TYPES);
  const filtered = members.filter(
    (m) => roles.includes(m.role) && m.memberId,
  );
  if (!filtered.length) return [];

  const ids = [...new Set(filtered.map((m) => m.memberId))];
  const found = await db.card.findMany({
    where: { id: { in: ids }, userId },
    select: { id: true, type: true },
  });
  const typeById = new Map(found.map((c) => [c.id, c.type]));

  return filtered.filter((m) => {
    const t = typeById.get(m.memberId);
    return t === MEMBER_ROLE_TYPES[m.role];
  });
}
