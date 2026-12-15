// 在无子进程的环境下把 TS 模块转成 CJS，用于本地逻辑测试（仅测试脚本使用）。
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const root = process.cwd();
const outDir = path.join(root, "scripts", "_t");
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

function emit(relSrc, relOut, patch) {
  const src = fs.readFileSync(path.join(root, relSrc), "utf8");
  const out = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    fileName: relSrc,
  }).outputText;
  const patched = patch ? patch(out) : out;
  fs.writeFileSync(path.join(outDir, relOut), patched);
}

emit("lib/storage.ts", "storage.js");
emit("lib/payqr.ts", "payqr.js", (code) =>
  code.replace('require("@/lib/storage")', 'require("./storage.js")'),
);
emit("app/api/pay-qr/route.ts", "payqr-route.js", patchAliases);
emit("app/api/pay-qr/[method]/route.ts", "payqr-method.js", patchAliases);

function patchAliases(code) {
  return code
    .replace('require("@/lib/payqr")', 'require("./payqr.js")')
    .replace('require("@/lib/storage")', 'require("./storage.js")');
}

console.log("emitted to scripts/_t");
