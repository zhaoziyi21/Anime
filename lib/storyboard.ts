export type ShotLine = {
  type: "dialogue" | "narration";
  text: string;
  characterCardId?: string | null;
};

export type Shot = {
  index: number;
  duration: number;
  sceneDesc: string;
  shotSize: string;
  lighting: string;
  lines: ShotLine[];
  sfx: string;
  cameraMove: string;
  finalPrompt: string;
  color?: string;
  imageAssetId?: string | null;
  videoAssetId?: string | null;
  audioAssetId?: string | null;
  status?: "idle" | "generating" | "done" | "failed";
  _hash?: string;
};

export const SHOT_SIZES = ["特写", "近景", "中景", "全景", "远景"];
export const CAMERA_MOVES = [
  "推镜",
  "拉镜",
  "摇镜",
  "跟镜",
  "俯拍",
  "仰拍",
  "固定机位",
  "环绕",
  "升格",
  "手持晃动",
];

const CN_DIGITS: Record<string, number> = {
  零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
};

function chineseToNumber(s: string): number | null {
  if (!s) return null;
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  if (s === "十") return 10;
  const ten = s.indexOf("十");
  if (ten >= 0) {
    const left = s.slice(0, ten);
    const right = s.slice(ten + 1);
    const tens = left ? (CN_DIGITS[left] ?? null) : 1;
    const ones = right ? (CN_DIGITS[right] ?? null) : 0;
    if (tens == null || ones == null) return null;
    return tens * 10 + ones;
  }
  if (s.length === 1) return CN_DIGITS[s] ?? null;
  return null;
}

// 从剧本中提取期望的镜头数量（如「四个分镜」「4个镜头」）；未明确指定返回 null。
export function extractShotCount(script: string): number | null {
  const re = /(\d+|[零一二两三四五六七八九十]+)\s*个?\s*(?:分镜|镜头)/g;
  let m;
  let last: number | null = null;
  while ((m = re.exec(script))) {
    const n = chineseToNumber(m[1]);
    if (n != null) last = n;
  }
  return last;
}

const STORYBOARD_FIELDS = `每项字段：index(镜号), duration(时长秒, 5-15), sceneDesc(画面描述), shotSize(景别), lighting(光影氛围), lines(对白旁白数组), sfx(音效, 无则"无"), cameraMove(运镜)。
lines 每项：{ "type": "dialogue"|"narration", "text": "...", "characterCardId": null }。`;

export function storyboardPrompt(script: string, shotCount?: number | null): string {
  const countLine =
    shotCount && shotCount > 0
      ? `镜头数量：把下面的剧本【完整地】拆成恰好 ${shotCount} 个镜头，覆盖全部剧情、一点都不能遗漏，不要多也不要少。`
      : "镜头数量：按剧本内容合理拆分，完整覆盖全部剧情。";
  return `你是分镜导演。把下面的剧本拆成分镜，严格输出 JSON 数组（不要多余文字，不要 markdown 代码块）。
${countLine}
${STORYBOARD_FIELDS}
剧本：
${script}`;
}

// 数量不符时的纠正重试提示词：强调「完整覆盖剧情」+「恰好 N 个镜头」
export function storyboardRetryPrompt(script: string, shotCount: number, actualCount: number): string {
  return `你是分镜导演。你上一次把剧本拆成了 ${actualCount} 个镜头，但剧本要求恰好 ${shotCount} 个镜头。请把整段剧本【完整地】重新拆成恰好 ${shotCount} 个镜头，覆盖全部剧情、一点都不能遗漏，不要多也不要少。严格输出 JSON 数组（不要多余文字，不要 markdown 代码块）。
${STORYBOARD_FIELDS}
剧本：
${script}`;
}

export function synthesizePrompt(shot: Shot): string {
  const parts: string[] = [];
  if (shot.shotSize) parts.push(shot.shotSize);
  if (shot.sceneDesc) parts.push(shot.sceneDesc);
  if (shot.lighting) parts.push(`光影：${shot.lighting}`);
  if (shot.cameraMove) parts.push(`运镜：${shot.cameraMove}`);
  return parts.join("，");
}

function hashInputs(shot: Shot): string {
  return JSON.stringify([
    shot.duration,
    shot.sceneDesc,
    shot.shotSize,
    shot.lighting,
    shot.lines,
    shot.sfx,
    shot.cameraMove,
  ]);
}

// 把外部/模型返回的原始 JSON 规范化成 Shot[]，并合成最终提示词 + 记录哈希。
// 注意：这里不做数量截断——剧情不能被丢，数量不符由调用方带纠正提示重试。
export function normalizeShots(raw: unknown): Shot[] {
  const arr = Array.isArray(raw) ? raw : [];
  return arr.map((r: any, i) => {
    const shot: Shot = {
      index: (r?.index ?? i + 1) as number,
      duration: clamp((r?.duration ?? 5) as number, 5, 15),
      sceneDesc: String(r?.sceneDesc ?? ""),
      shotSize: String(r?.shotSize ?? ""),
      lighting: String(r?.lighting ?? ""),
      lines: normalizeLines(r?.lines),
      sfx: String(r?.sfx ?? "无"),
      cameraMove: String(r?.cameraMove ?? ""),
      finalPrompt: "",
      status: "idle",
    };
    shot.finalPrompt = synthesizePrompt(shot);
    shot._hash = hashInputs(shot);
    return shot;
  });
}

function normalizeLines(raw: unknown): ShotLine[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((l: any) => l && typeof l.text === "string")
    .map((l: any) => ({
      type: l.type === "dialogue" ? "dialogue" : "narration",
      text: String(l.text),
      characterCardId: l.characterCardId ?? null,
    }));
}

// 是否「内容已变更」（输入列变化但最终提示词未重合成）
export function isPromptDirty(shot: Shot): boolean {
  return hashInputs(shot) !== (shot._hash ?? "");
}

export function markPromptSynced(shot: Shot): Shot {
  shot.finalPrompt = synthesizePrompt(shot);
  shot._hash = hashInputs(shot);
  return shot;
}

export function linesToText(lines: ShotLine[]): string {
  return lines.map((l) => `${l.type === "dialogue" ? "对白" : "旁白"}：${l.text}`).join("\n");
}

export function textToLines(text: string): ShotLine[] {
  return text
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const isDialogue = s.startsWith("对白：");
      const body = isDialogue ? s.slice(3) : s.startsWith("旁白：") ? s.slice(3) : s;
      return { type: isDialogue ? "dialogue" : "narration", text: body, characterCardId: null };
    });
}

function clamp(n: number, lo: number, hi: number): number {
  const x = Number.isFinite(n) ? Math.round(n) : lo;
  return Math.min(hi, Math.max(lo, x));
}

// 脚本节点解析出的 @引用（画布节点或资产库素材，含已解析的参考图 assetId）
export type ScriptRef = {
  id: string; // 节点 id 或资产 id
  name: string; // 展示名（label / 资产名）
  kind: string; // 节点类型或资产 kind（通常 "IMAGE"）
  type: "node" | "asset";
  assetId: string; // 可作为参考图的资产 id
};

// 从文本中按「已知名字」匹配 @引用（边界规则与 nodeGenerate.rewriteMentions 一致：
// @名后不能紧跟单词/CJK 字符，避免 @皮衣 误匹配 @皮衣女性.jpg 的一部分）。
export function matchMentionedNames(text: string, names: string[]): string[] {
  const sorted = [...new Set(names.filter(Boolean))].sort((a, b) => b.length - a.length);
  const found: string[] = [];
  const seen = new Set<string>();
  let pos = 0;
  while (pos < text.length) {
    const at = text.indexOf("@", pos);
    if (at < 0) break;
    let matched: string | null = null;
    for (const name of sorted) {
      if (text.startsWith(`@${name}`, at)) {
        const next = text[at + 1 + name.length];
        if (!next || !/[\w\u4e00-\u9fa5]/.test(next)) {
          matched = name;
          break;
        }
      }
    }
    if (!matched) {
      pos = at + 1;
      continue;
    }
    if (!seen.has(matched)) {
      seen.add(matched);
      found.push(matched);
    }
    pos = at + 1 + matched.length;
  }
  return found;
}
