import { CardType } from "@prisma/client";

export const CARD_TYPES = [
  CardType.ROLE,
  CardType.SCENE,
  CardType.ITEM,
  CardType.STYLE,
  CardType.VOICE,
  CardType.SET,
] as const;

export const CARD_TYPE_LABELS: Record<CardType, string> = {
  ROLE: "角色卡",
  SCENE: "场景卡",
  ITEM: "物品卡",
  STYLE: "风格卡",
  VOICE: "音色",
  SET: "设定卡",
};

// 各类型卡的默认字段
export function defaultData(type: CardType): Record<string, unknown> {
  switch (type) {
    case CardType.ROLE:
      return {
        characterSetting: "",
        dialogueTone: "",
        voiceId: null,
        customPrompt: "",
      };
    case CardType.SCENE:
      return { sceneDescription: "", sceneDetails: "", sceneType: "" };
    case CardType.ITEM:
      return { description: "" };
    case CardType.STYLE:
      return { styleDescription: "", customPrompt: "" };
    case CardType.VOICE:
      return { voiceDescription: "", recordingAssetId: null, prompt: "" };
    default:
      return {};
  }
}

export const MAX_CARD_IMAGES = 5;
