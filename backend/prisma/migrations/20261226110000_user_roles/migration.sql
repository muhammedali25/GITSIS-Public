-- Tek rol modeli: kişiye verilmiş roller. Yalnız tablo, dizin ve yabancı anahtarlar.
-- Veri doldurulmaz: satırları her açılışta reconcileUserRoles (src/userRoles.js) uzlaştırır.

-- CreateTable
CREATE TABLE "UserRole" (
    "userId" TEXT NOT NULL,
    "roleKey" TEXT NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "carried" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" TEXT,

    CONSTRAINT "UserRole_pkey" PRIMARY KEY ("userId","roleKey")
);

-- CreateIndex
CREATE INDEX "UserRole_roleKey_idx" ON "UserRole"("roleKey");

-- AddForeignKey
ALTER TABLE "UserRole" ADD CONSTRAINT "UserRole_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserRole" ADD CONSTRAINT "UserRole_roleKey_fkey" FOREIGN KEY ("roleKey") REFERENCES "SystemRole"("key") ON DELETE CASCADE ON UPDATE CASCADE;
