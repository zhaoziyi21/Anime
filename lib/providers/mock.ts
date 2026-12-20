import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { runFfmpeg } from "../ffmpeg";
import { extractShotCount } from "../storyboard";
import type {
  TextPayload,
  ImagePayload,
  VideoPayload,
  AudioPayload,
  VisionPayload,
  TextResult,
  BinaryResult,
} from "./types";

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export async function mockText(p: TextPayload): Promise<TextResult> {
  await sleep(400);
  const text = p.jsonMode
    ? JSON.stringify(mockShots(extractShotCount(p.prompt) ?? 3))
    : `【测试文本】${p.prompt}\n\n（内置测试模型生成的占位内容，用于验证生成链路。）`;
  return {
    kind: "text",
    text,
    usage: {
      promptTokens: Math.max(1, Math.ceil(p.prompt.length / 4)),
      completionTokens: Math.max(1, Math.ceil(text.length / 4)),
    },
  };
}

function mockShots(count = 3) {
  const templates = [
    {
      duration: 6,
      sceneDesc: "雨夜街头，少年剑客缓步走入巷口，斗笠压低遮住半张脸",
      shotSize: "全景",
      lighting: "冷蓝调月夜，雨丝漫射",
      lines: [{ type: "narration", text: "这座城，已经很久没有下过这样的雨了。", characterCardId: null }],
      sfx: "雨声",
      cameraMove: "推镜",
    },
    {
      duration: 5,
      sceneDesc: "剑客抬头，眼神凌厉，右手按在剑柄上",
      shotSize: "近景",
      lighting: "一道闪电照亮面庞",
      lines: [{ type: "dialogue", text: "出来吧。", characterCardId: null }],
      sfx: "雷声",
      cameraMove: "固定机位",
    },
    {
      duration: 8,
      sceneDesc: "巷尾黑影缓缓现身，两人对峙，气氛凝固",
      shotSize: "中景",
      lighting: "逆光剪影，冷雾弥漫",
      lines: [{ type: "narration", text: "命运的齿轮，在这一刻开始转动。", characterCardId: null }],
      sfx: "无",
      cameraMove: "摇镜",
    },
  ];
  return Array.from({ length: Math.max(1, Math.round(count)) }, (_, i) => {
    const t = templates[i % templates.length];
    return { index: i + 1, ...t };
  });
}

export async function mockImage(p: ImagePayload): Promise<BinaryResult> {
  await sleep(600);
  return {
    kind: "binary",
    data: TINY_PNG,
    mimeType: "image/png",
    ext: "png",
    usage: { images: p.count || 1, width: p.width, height: p.height },
  };
}

export async function mockVideo(p: VideoPayload): Promise<BinaryResult> {
  await sleep(900);
  const seconds = Math.max(1, Math.min(10, Math.round(p.seconds || 5)));
  // 生成合法样例 mp4（testsrc 动态测试图），保证无 key 时也能端到端验证拼接/播放
  const dir = await mkdtemp(path.join(tmpdir(), "anime-mock-video-"));
  const outPath = path.join(dir, "mock.mp4");
  try {
    await runFfmpeg([
      "-f",
      "lavfi",
      "-i",
      `testsrc=size=640x360:rate=24:duration=${seconds}`,
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-y",
      outPath,
    ]);
    const data = await readFile(outPath);
    return {
      kind: "binary",
      data,
      mimeType: "video/mp4",
      ext: "mp4",
      usage: { seconds },
    };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function mockVision(p: VisionPayload): Promise<TextResult> {
  await sleep(400);
  return {
    kind: "text",
    text: "杰作，最佳画质，超高细节。画面主体：一个少女站在雪地中回望。场景构图：远景，雪夜小镇。画风：日系动漫。光影氛围：冷蓝调月夜，柔和逆光。（测试反推）",
    usage: { promptTokens: 12, completionTokens: 48 },
  };
}

export async function mockAudio(p: AudioPayload): Promise<BinaryResult> {
  await sleep(500);
  const text = p.text || p.prompt || "音频";
  const data = Buffer.from(`mock audio: ${text}`, "utf8");
  return {
    kind: "binary",
    data,
    mimeType: "audio/mpeg",
    ext: "mp3",
    usage: { chars: text.length },
  };
}
