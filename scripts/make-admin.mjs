import { PrismaClient } from "@prisma/client";

// 开发者工具：把指定账号设为管理员。
const account = process.argv[2];
if (!account) {
  console.error("用法: node make-admin.mjs <account>");
  process.exit(1);
}
const prisma = new PrismaClient();
const user = await prisma.user.update({
  where: { account },
  data: { role: "ADMIN" },
});
console.log(`admin ok: ${user.account} role=${user.role}`);
await prisma.$disconnect();
