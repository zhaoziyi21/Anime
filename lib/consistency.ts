import { CardType } from "@prisma/client";
import { readFile } from "node:fs/promises";
import { db } from "@/lib/db";
import { absPath } from "@/lib/storage";

// 一致性系统（MVP）：把绑定的卡解析为「文字兜底 + 参考图 + 首帧锁脸」。
// 提示词优先级由调用方控制：分镜最终提示词 > 卡自定义提示词 > 卡设定自动拼接。

export type CardBindings = {
  roleCardIds?: string[];
  sceneCardIds?: string[];
  itemCardIds?: string[];
  styleCardId?: string;
};

export type ResolvedBindings = {
  textPrefix: string; // 拼在生成提示词开头
  refImageUrls: string[]; // 参考图 URL（各卡首图）
  refImageIds: string[]; // 参考图资产 ID（Seedance 全模态参考用）
  firstFrameUrl?: string; // 首个角色卡首图（图生视频首帧锁脸）
  firstFrameId?: string; // 首帧资产 ID（Seedance 用）
};

type CardData = Record<string, unknown>;

function safeParse(data: string): CardData {
  try {
    return JSON.parse(data) as CardData;
  } catch {
    return {};
  }
}

function textOf(type: CardType, d: CardData): string {
  switch (type) {
    case CardType.ROLE:
      return ["characterSetting", "dialogueTone", "customPrompt"]
        .map((k) => (d[k] ? String(d[k]).trim() : ""))
        .filter(Boolean)
        .join("；");
    case CardType.SCENE:
      return ["sceneDescription", "sceneDetails", "sceneType"]
        .map((k) => (d[k] ? String(d[k]).trim() : ""))
        .filter(Boolean)
        .join("；");
    case CardType.ITEM:
      return d.description ? String(d.description).trim() : "";
    case CardType.STYLE:
      return ["styleDescription", "customPrompt"]
        .map((k) => (d[k] ? String(d[k]).trim() : ""))
        .filter(Boolean)
        .join("；");
    default:
      return "";
  }
}

const TYPE_LABEL: Record<CardType, string> = {
  ROLE: "角色卡",
  SCENE: "场景卡",
  ITEM: "物品卡",
  STYLE: "风格卡",
  VOICE: "音色",
  SET: "设定卡",
};

export async function resolveBindings(
  userId: string,
  bindings: CardBindings | undefined,
): Promise<ResolvedBindings> {
  const result: ResolvedBindings = { textPrefix: "", refImageUrls: [], refImageIds: [] };
  if (!bindings) return result;

  const roleIds = bindings.roleCardIds ?? [];
  const sceneIds = bindings.sceneCardIds ?? [];
  const itemIds = bindings.itemCardIds ?? [];
  const styleIds = bindings.styleCardId ? [bindings.styleCardId] : [];

  const ids = [...new Set([...roleIds, ...sceneIds, ...itemIds, ...styleIds])];
  if (!ids.length) return result;

  const cards = await db.card.findMany({
    where: { id: { in: ids }, userId },
    include: { images: { include: { asset: true }, orderBy: { order: "asc" } } },
  });
  const byId = new Map(cards.map((c) => [c.id, c]));

  const lines: string[] = [];
  const collect = (list: string[]): void => {
    for (const id of list) {
      const c = byId.get(id);
      if (!c) continue;
      const d = safeParse(c.data);
      const text = textOf(c.type, d);
      if (text) lines.push(`${TYPE_LABEL[c.type]}「${c.name}」：${text}`);
      const img = c.images[0];
      if (img) {
        result.refImageUrls.push(`/api/files/${img.asset.id}`);
        result.refImageIds.push(img.asset.id);
      }
    }
  };

  collect(roleIds);
  collect(sceneIds);
  collect(itemIds);
  collect(styleIds);

  // 首帧锁脸：按用户绑定顺序取第一个「角色卡且有图」的卡（不再依赖 DB 返回顺序）
  let firstRoleImg: { asset: { id: string } } | undefined;
  for (const id of roleIds) {
    const c = byId.get(id);
    if (c?.type === CardType.ROLE && c.images[0]) {
      firstRoleImg = c.images[0];
      break;
    }
  }
  if (firstRoleImg) {
    result.firstFrameUrl = `/api/files/${firstRoleImg.asset.id}`;
    result.firstFrameId = firstRoleImg.asset.id;
  }

  result.textPrefix = lines.join("\n");
  return result;
}

// @ 引用（按 ID 解析）：把被引用的卡/素材解析为「文字 + 参考图」，
// 让 AI 真正看到被引用内容（而非只有 @名字）。
export type Reference = { id: string; kind: "asset" | "card" };

export type ResolvedReferences = {
  textPrefix: string;
  refImageUrls: string[]; // 图片 URL（图片节点 provider 用）
  refImageIds: string[]; // 图片资产 ID
  refVideoIds: string[]; // 视频资产 ID
  refAudioIds: string[]; // 音频资产 ID
};

export async function resolveReferences(
  userId: string,
  refs: Reference[] | undefined,
): Promise<ResolvedReferences> {
  const lines: string[] = [];
  const urls: string[] = [];
  const imageIds: string[] = [];
  const videoIds: string[] = [];
  const audioIds: string[] = [];
  if (!refs || !refs.length) {
    return { textPrefix: "", refImageUrls: [], refImageIds: [], refVideoIds: [], refAudioIds: [] };
  }

  const cardIds = refs.filter((r) => r.kind === "card").map((r) => r.id);
  const assetIds = refs.filter((r) => r.kind === "asset").map((r) => r.id);

  if (cardIds.length) {
    const cards = await db.card.findMany({
      where: { id: { in: cardIds }, userId },
      include: { images: { include: { asset: true }, orderBy: { order: "asc" } } },
    });
    for (const c of cards) {
      const text = textOf(c.type, safeParse(c.data));
      if (text) lines.push(`${TYPE_LABEL[c.type]}「${c.name}」：${text}`);
      const img = c.images[0];
      if (img) {
        urls.push(`/api/files/${img.asset.id}`);
        imageIds.push(img.asset.id);
      }
    }
  }

  if (assetIds.length) {
    const assets = await db.asset.findMany({ where: { id: { in: assetIds }, userId } });
    for (const a of assets) {
      if (a.kind === "IMAGE") {
        urls.push(`/api/files/${a.id}`);
        imageIds.push(a.id);
      } else if (a.kind === "TEXT") {
        const content = await readFile(absPath(a.path), "utf8").catch(() => "");
        if (content) lines.push(`素材「${a.name}」：${content.slice(0, 2000)}`);
      } else if (a.kind === "VIDEO") {
        // 视频无法注入画面内容，仅注入名称供模型知晓存在该参考
        lines.push(`视频素材「${a.name}」`);
        videoIds.push(a.id);
      } else if (a.kind === "AUDIO") {
        // 音频无法注入声音内容，仅注入名称供模型知晓存在该参考
        lines.push(`音频素材「${a.name}」`);
        audioIds.push(a.id);
      }
    }
  }

  return {
    textPrefix: lines.join("\n"),
    refImageUrls: urls,
    refImageIds: imageIds,
    refVideoIds: videoIds,
    refAudioIds: audioIds,
  };
}
