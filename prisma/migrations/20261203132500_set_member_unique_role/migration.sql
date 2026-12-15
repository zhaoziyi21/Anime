-- DropIndex
DROP INDEX "SetCardMember_setCardId_memberId_key";

-- CreateIndex
CREATE UNIQUE INDEX "SetCardMember_setCardId_memberId_role_key" ON "SetCardMember"("setCardId", "memberId", "role");
