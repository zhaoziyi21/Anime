// 无子进程环境下的类型检查：node scripts/_typecheck.cjs（结果写入 scripts/_tc.log）
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const root = process.cwd();
const cfgPath = path.join(root, "tsconfig.json");
const readResult = ts.readConfigFile(cfgPath, ts.sys.readFile);
if (readResult.error) {
  fs.writeFileSync(
    path.join(root, "scripts", "_tc.log"),
    ts.flattenDiagnosticMessageText(readResult.error.messageText, "\n"),
  );
  process.exit(1);
}

const parsed = ts.parseJsonConfigFileContent(
  readResult.config,
  ts.sys,
  root,
  { noEmit: true },
  cfgPath,
);
const program = ts.createProgram(parsed.fileNames, parsed.options);
const diags = ts.getPreEmitDiagnostics(program);
const lines = diags.map((d) => {
  const msg = ts.flattenDiagnosticMessageText(d.messageText, "\n");
  if (!d.file || d.start === undefined) return msg;
  const pos = d.file.getLineAndCharacterOfPosition(d.start);
  return `${path.relative(root, d.file.fileName)}:${pos.line + 1}:${pos.character + 1} ${msg}`;
});

fs.writeFileSync(
  path.join(root, "scripts", "_tc.log"),
  lines.length ? lines.join("\n") : "OK: no type errors",
);
console.log(`diagnostics=${diags.length}`);
process.exitCode = diags.length ? 1 : 0;
