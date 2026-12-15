// 收款码存取逻辑测试：node scripts/_payqr_test2.cjs
require("./_emit_payqr.cjs");
const fs = require("node:fs");
const path = require("node:path");
const { readdir, readFile, rm } = require("node:fs/promises");
const { absPath } = require("./_t/storage.js");
const {
  findPayQr,
  payQrExtAllowed,
  payQrState,
  removePayQr,
  savePayQr,
} = require("./_t/payqr.js");

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function assert(cond, msg) {
  if (!cond) throw new Error("断言失败：" + msg);
}

async function main() {
  assert((await payQrState()).alipay === null, "初始应为空");

  const saved = await savePayQr("alipay", PNG_1X1, "png");
  assert(saved.mime === "image/png", "mime 应为 image/png");
  assert(saved.size === PNG_1X1.length, "文件大小应一致");

  const state = await payQrState();
  assert(
    state.alipay && state.alipay.url.startsWith("/api/pay-qr/alipay?v="),
    "状态 url 应带缓存击穿参数",
  );
  assert(state.wechat === null, "微信收款码不应受影响");

  const bytes = await readFile(absPath(saved.relPath));
  assert(bytes.equals(PNG_1X1), "读回内容应与写入一致");

  // 替换时旧扩展名文件必须清理
  const replaced = await savePayQr("alipay", Buffer.from("fake-jpeg"), "jpg");
  assert(replaced.ext === "jpg" && replaced.mime === "image/jpeg", "替换后应为 jpg");
  const files = await readdir(absPath("storage/pay"));
  assert(files.length === 1 && files[0] === "alipay.jpg", "目录应只剩 alipay.jpg，实际 " + files.join(","));

  assert(!payQrExtAllowed("gif"), "gif 应被拒绝");
  let threw = false;
  try {
    await savePayQr("wechat", Buffer.from("x"), "gif");
  } catch {
    threw = true;
  }
  assert(threw, "不支持扩展名应抛错");
  assert((await findPayQr("wechat")) === null, "失败的写入不应留下文件");

  await removePayQr("alipay");
  assert((await payQrState()).alipay === null, "删除后应为空");
  assert((await findPayQr("alipay")) === null, "删除后不应找到文件");

  console.log("PASS: 收款码 存取/替换/删除/校验 全部通过");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await rm(absPath("storage/pay"), { recursive: true, force: true });
    fs.rmSync(path.join(process.cwd(), "scripts", "_t"), { recursive: true, force: true });
  });
