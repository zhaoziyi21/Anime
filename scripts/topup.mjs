import { PrismaClient } from "@prisma/client";

// 开发者测试用：直接给用户加余额（走 RECHARGE 账本记录）。
const account = process.argv[2];
const amountCents = parseInt(process.argv[3] ?? "0", 10);
if (!account || !amountCents) {
  console.error("用法: node topup.mjs <account> <cents>");
  process.exit(1);
}

const prisma = new PrismaClient();
const user = await prisma.user.findUnique({ where: { account } });
if (!user) {
  console.error("用户不存在:", account);
  process.exit(1);
}
const updated = await prisma.user.update({
  where: { id: user.id },
  data: { balanceCents: { increment: amountCents } },
});
await prisma.transaction.create({
  data: {
    userId: user.id,
    kind: "RECHARGE",
    amountCents,
    balanceCents: updated.balanceCents,
    remark: "测试充值",
  },
});
console.log(`topup ok: ${account} balance=${updated.balanceCents}`);
await prisma.$disconnect();
