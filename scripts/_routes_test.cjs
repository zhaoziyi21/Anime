// 公开收款码接口测试：node scripts/_routes_test.cjs
require("./_emit_payqr.cjs");
const fs = require("node:fs");
const path = require("node:path");
const { rm } = require("node:fs/promises");
const { absPath } = require("./_t/storage.js");
const { savePayQr } = require("./_t/payqr.js");
const listRoute = require("./_t/payqr-route.js");
const methodRoute = require("./_t/payqr-method.js");

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function assert(cond, msg) {
  if (!cond) throw new Error("断言失败：" + msg);
}

async function main() {
  // 1) 空状态
  let res = await listRoute.GET();
  let body = await res.json();
  assert(res.status === 200, "列表接口应 200");
  assert(body.qr.alipay === null && body.qr.wechat === null, "初始列表应为空");
  assert(res.headers.get("cache-control") === "no-store", "列表应禁用缓存");

  // 2) 未上传时图片 404
  const missing = await methodRoute.GET(new Request("http://x/api/pay-qr/wechat"), {
    params: Promise.resolve({ method: "wechat" }),
  });
  assert(missing.status === 404, "未上传图片应 404");

  // 3) 上传后：列表出现 url，图片可读取
  await savePayQr("alipay", PNG_1X1, "png");
  res = await listRoute.GET();
  body = await res.json();
  assert(body.qr.alipay && body.qr.alipay.url.startsWith("/api/pay-qr/alipay?v="), "列表应返回支付宝 url");

  const img = await methodRoute.GET(new Request("http://x/api/pay-qr/alipay"), {
    params: Promise.resolve({ method: "alipay" }),
  });
  assert(img.status === 200, "图片接口应 200");
  assert(img.headers.get("content-type") === "image/png", "内容类型应为 png");
  const bytes = Buffer.from(await img.arrayBuffer());
  assert(bytes.equals(PNG_1X1), "返回图片字节应一致");

  // 4) 非法 method → 404
  const bad = await methodRoute.GET(new Request("http://x/api/pay-qr/foo"), {
    params: Promise.resolve({ method: "foo" }),
  });
  assert(bad.status === 404, "非法收款方式应 404");

  console.log("PASS: 公开收款码接口（列表 / 图片 / 404）全部通过");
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
