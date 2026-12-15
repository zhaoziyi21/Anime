import type { NodeType } from "@/lib/nodeTypes";
import { CAMERA_MOVES } from "@/lib/storyboard";

// 图片画质选项 → 质量词（只拼进提示词，不改尺寸）。
export type ImageQuality = "standard" | "hd" | "ultra";

export const IMAGE_QUALITIES: { value: ImageQuality; label: string; words: string }[] = [
  { value: "standard", label: "标准", words: "" },
  { value: "hd", label: "高清", words: "高清画质" },
  { value: "ultra", label: "超清", words: "超高清，8K，超高细节" },
];

// 节点「格式选项」的统一形态；运镜/时长/尺寸/画质等均为选项，是唯一权威。
export type FormatOptions = {
  ratio?: string;
  seconds?: number;
  resolution?: string;
  camera?: string;
  imageQuality?: ImageQuality;
};

// 图片画质词：放在提示词开头，作为正向质量词。
export function imageQualityPrefix(q?: ImageQuality): string {
  const it = IMAGE_QUALITIES.find((x) => x.value === q);
  return it?.words ? `${it.words}\n` : "";
}

// 把选中选项渲染成追加在提示词末尾的「格式参数（以本条为准）」隐藏指令。
// 作用：既满足「选项拼进提示词」，又作为矛盾时的最终语言约束。
export function renderFormatSuffix(type: NodeType, o: FormatOptions): string {
  const parts: string[] = [];
  if (type === "VIDEO") {
    if (o.ratio) parts.push(`比例 ${o.ratio}`);
    if (o.resolution) parts.push(`清晰度 ${o.resolution}`);
    if (o.seconds) parts.push(`时长 ${o.seconds} 秒`);
    if (o.camera) parts.push(`运镜 ${o.camera}`);
  } else if (type === "IMAGE") {
    if (o.ratio) parts.push(`比例 ${o.ratio}`);
  }
  if (!parts.length) return "";
  return `\n\n格式参数（以本条为准，忽略提示词中与这些参数冲突的描述）：${parts.join("；")}`;
}

// 冲突清洗：把提示词里与选项冲突的格式关键词改写成选项值（源头消除矛盾）。
export function cleanFormatConflicts(
  prompt: string,
  type: NodeType,
  o: FormatOptions,
): { prompt: string; corrections: string[] } {
  const corrections: string[] = [];
  let p = prompt;

  if (type === "VIDEO") {
    const dur = p.match(/(\d+)\s*秒/);
    if (dur && o.seconds && parseInt(dur[1], 10) !== o.seconds) {
      p = p.replace(dur[0], `${o.seconds}秒`);
      corrections.push(`时长 ${dur[0]}→${o.seconds}秒`);
    }
    const res = p.match(/\b(480p|720p|1080p)\b/i);
    if (res && o.resolution && res[1].toLowerCase() !== o.resolution.toLowerCase()) {
      p = p.replace(res[0], o.resolution);
      corrections.push(`清晰度 ${res[0]}→${o.resolution}`);
    }
    const ratio = p.match(/(16:9|9:16|1:1|4:3|3:4)/);
    if (ratio && o.ratio && ratio[1] !== o.ratio) {
      p = p.replace(ratio[0], o.ratio);
      corrections.push(`比例 ${ratio[0]}→${o.ratio}`);
    }
    if (o.camera) {
      for (const cam of CAMERA_MOVES) {
        if (cam !== o.camera && p.includes(cam)) {
          p = p.split(cam).join(o.camera);
          corrections.push(`运镜 ${cam}→${o.camera}`);
        }
      }
    }
  } else if (type === "IMAGE") {
    const ratio = p.match(/(1:1|16:9|9:16|4:3|3:4)/);
    if (ratio && o.ratio && ratio[1] !== o.ratio) {
      p = p.replace(ratio[0], o.ratio);
      corrections.push(`比例 ${ratio[0]}→${o.ratio}`);
    }
  }

  return { prompt: p, corrections };
}
