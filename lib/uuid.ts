// 生成 UUID v4 的通用工具，兼容浏览器与 Node。
//
// 浏览器里的全局 crypto.randomUUID 只在「安全上下文」（https 或 localhost）
// 可用；当应用通过普通 http（例如 http://局域网IP:3000）访问时，
// crypto.randomUUID 会是 undefined，调用即抛出
// "crypto.randomUUID is not a function"。
//
// 因此这里优先使用 crypto.randomUUID，不可用时回退到 crypto.getRandomValues
// （在所有现代浏览器、包括非安全上下文都可用），最后再兜底 Math.random。

export function randomUUID(): string {
  const cryptoObj = globalThis.crypto;
  if (typeof cryptoObj?.randomUUID === "function") {
    return cryptoObj.randomUUID();
  }
  return uuidFromBytes();
}

function uuidFromBytes(): string {
  const cryptoObj = globalThis.crypto;
  const bytes = new Uint8Array(16);
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    cryptoObj.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  // 设置 version 4 与 variant 10 位，符合 RFC 4122。
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
