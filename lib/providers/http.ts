// 通用 HTTP 工具：超时 + 指数退避重试（仅网络错误 / 可重试状态码，4xx 不重试）、
// 异步任务轮询、结果下载。供各 provider 复用。

export type HttpOpts = {
  timeoutMs?: number; // 单请求超时，默认 60s
  retries?: number; // 额外重试次数，默认 2
  retryStatuses?: number[]; // 可重试状态码，默认 408/429/5xx
};

export class HttpError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// —— 内存限流（按 host 令牌桶）+ 熔断器（进程内，单机部署足够）——
const RATE_LIMIT_RPM: Record<string, number> = {
  "api.deepseek.com": 60,
  "dashscope.aliyuncs.com": 60,
  "open.bigmodel.cn": 60,
  "api.moonshot.cn": 60,
  "ark.cn-beijing.volces.com": 60,
  "api.minimaxi.chat": 30,
  "api-beijing.klingai.com": 30,
  "api.vidu.cn": 30,
  "api.884819.xyz": 60,
};

const buckets = new Map<string, { tokens: number; last: number }>();
const breakers = new Map<string, { failures: number; openUntil: number }>();
const BREAKER_THRESHOLD = 5;
const BREAKER_COOLDOWN_MS = 60_000;

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function acquireToken(host: string): void {
  const rpm = RATE_LIMIT_RPM[host] ?? 60;
  const now = Date.now();
  const b = buckets.get(host) ?? { tokens: rpm, last: now };
  b.tokens = Math.min(rpm, b.tokens + ((now - b.last) / 60_000) * rpm);
  b.last = now;
  if (b.tokens < 1) throw new HttpError(`请求过于频繁（${host}），请稍后再试`, 429);
  b.tokens -= 1;
  buckets.set(host, b);
}

function checkBreaker(host: string): void {
  const b = breakers.get(host);
  if (b && b.openUntil > Date.now()) {
    throw new HttpError(`${host} 熔断中，请稍后再试`, 409);
  }
}

function recordBreaker(host: string, ok: boolean): void {
  const b = breakers.get(host) ?? { failures: 0, openUntil: 0 };
  if (ok) {
    b.failures = 0;
    b.openUntil = 0;
  } else {
    b.failures += 1;
    if (b.failures >= BREAKER_THRESHOLD) {
      b.openUntil = Date.now() + BREAKER_COOLDOWN_MS;
      b.failures = 0;
    }
  }
  breakers.set(host, b);
}

async function fetchOnce(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

// 带重试的 JSON 请求。成功返回解析后的 JSON；空 body 返回 {}。
export async function httpJson<T = unknown>(
  url: string,
  init: RequestInit = {},
  opts: HttpOpts = {},
): Promise<T> {
  const retries = opts.retries ?? 2;
  const timeoutMs = opts.timeoutMs ?? 60_000;
  const retryStatuses = opts.retryStatuses ?? [408, 429, 500, 502, 503, 504];
  const host = hostOf(url);
  checkBreaker(host);

  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await sleep(1000 * 2 ** (attempt - 1));
    try {
      acquireToken(host);
      const res = await fetchOnce(url, init, timeoutMs);
      const body = await res.text();
      if (res.ok) {
        recordBreaker(host, true);
        return body ? (JSON.parse(body) as T) : ({} as T);
      }
      lastErr = new HttpError(`HTTP ${res.status}: ${body.slice(0, 400)}`, res.status);
      if (!retryStatuses.includes(res.status)) throw lastErr;
    } catch (e) {
      if (e instanceof HttpError && !retryStatuses.includes(e.status ?? 0)) throw e;
      // 网络错误 / 超时(AbortError) / 可重试状态码：进入下一轮重试
      lastErr = e instanceof Error ? e : new Error(String(e));
    }
  }
  recordBreaker(host, false);
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export type PollResult<T> = { done: boolean; value?: T; error?: string };

// 轮询异步任务直到完成或超时。check 返回 done=false 表示继续等待。
export async function pollUntil<T>(
  check: () => Promise<PollResult<T>>,
  opts: { timeoutMs?: number; intervalMs?: number } = {},
): Promise<T> {
  const timeoutMs = opts.timeoutMs ?? 10 * 60_000;
  const intervalMs = opts.intervalMs ?? 3000;
  const start = Date.now();
  for (;;) {
    const r = await check();
    if (r.done) {
      if (r.error) throw new Error(r.error);
      if (r.value === undefined) throw new Error("任务完成但无结果");
      return r.value;
    }
    if (Date.now() - start > timeoutMs) throw new Error("任务轮询超时");
    await sleep(intervalMs);
  }
}

// 下载二进制结果。
export async function downloadBuffer(
  url: string,
  timeoutMs = 60_000,
): Promise<{ data: Buffer; mimeType: string }> {
  const res = await fetchOnce(url, {}, timeoutMs);
  if (!res.ok) throw new HttpError(`下载失败 HTTP ${res.status}`, res.status);
  const data = Buffer.from(await res.arrayBuffer());
  const mimeType = res.headers.get("content-type") ?? "application/octet-stream";
  return { data, mimeType };
}

// 由 mime 推导扩展名（落盘用）。
export function extFromMime(mime: string, fallback: string): string {
  const m = (mime || "").toLowerCase();
  if (m.includes("png")) return "png";
  if (m.includes("jpeg") || m.includes("jpg")) return "jpg";
  if (m.includes("webp")) return "webp";
  if (m.includes("mp4")) return "mp4";
  if (m.includes("mpeg")) return "mp3";
  if (m.includes("wav")) return "wav";
  if (m.includes("ogg")) return "ogg";
  if (m.includes("text") || m.includes("json")) return "txt";
  return fallback;
}
