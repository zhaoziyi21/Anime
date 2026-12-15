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

export function storyboardPrompt(script: string): string {
  return `你是分镜导演。把下面的剧本拆成分镜，严格输出 JSON 数组（不要多余文字，不要 markdown 代码块）。
每项字段：index(镜号), duration(时长秒, 5-15), sceneDesc(画面描述), shotSize(景别), lighting(光影氛围), lines(对白旁白数组), sfx(音效, 无则"无"), cameraMove(运镜)。
lines 每项：{ "type": "dialogue"|"narration", "text": "...", "characterCardId": null }。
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
