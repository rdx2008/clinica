-- AlterTable
ALTER TABLE "WaAccount" ADD COLUMN     "evoInstance" TEXT,
ADD COLUMN     "evoNumber" TEXT,
ADD COLUMN     "evoTokenEnc" TEXT,
ADD COLUMN     "provider" TEXT NOT NULL DEFAULT 'META',
ADD COLUMN     "webhookSecret" TEXT,
ALTER COLUMN "phoneNumberId" DROP NOT NULL,
ALTER COLUMN "wabaId" DROP NOT NULL,
ALTER COLUMN "tokenEnc" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "WaAccount_evoInstance_key" ON "WaAccount"("evoInstance");

