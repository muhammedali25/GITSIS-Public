// ============================================================================
//  signature.js — Elektronik imza (TRC-05): onay/red oyu, oy verenin PAROLASIYLA
//  yeniden dogrulanir. Parola ASLA saklanmaz/loglanmaz. Dogrulama giris
//  (login) ile AYNI yolu kullanir: yerel kullanici -> auth.js verifyPassword
//  (bcrypt); LDAP kullanicisi -> dizin bind'i (ldap.js authenticate), sonuc
//  ldapId ile eslesmeli. Yanlis parola, giristeki ile ayni sayaca
//  (failedAttempts / lockedUntil) yazilir; kilitli hesap imza atamaz.
// ============================================================================
const err = (msg, status, code) => Object.assign(new Error(msg), { status, code });

/**
 * @param {object} prisma
 * @param {{userId:string, password:unknown, pid?:string,
 *          getDirectory?: () => Promise<{config:object, directory:object}>}} args
 * @throws 401 SIGNATURE_REQUIRED | 401 SIGNATURE_INVALID | 423 account_locked | 503 SIGNATURE_UNAVAILABLE
 */
export async function verifySignature(prisma, { userId, password, pid, getDirectory }) {
  if (typeof password !== 'string' || password.length === 0)
    throw err('Elektronik imza için parolanızı girmelisiniz.', 401, 'SIGNATURE_REQUIRED');
  const { verifyPassword, MAX_LOGIN_ATTEMPTS, LOCK_DURATION_MS } = await import('./auth.js');
  const user = await prisma.user.findUnique({ where: { id: String(userId) } });
  if (!user || user.isActive === false) throw err('Kullanıcı bulunamadı veya devre dışı.', 401, 'SIGNATURE_INVALID');
  if (user.lockedUntil && user.lockedUntil > new Date())
    throw err('Hesap geçici olarak kilitlendi. Daha sonra tekrar deneyin.', 423, 'account_locked');

  let ok;
  if (user.authProvider === 'ldap') {
    const { ldapConfig, ldapDirectory } = await import('./ldap.js');
    const { directory } = getDirectory ? await getDirectory() : { directory: ldapDirectory, config: ldapConfig };
    try {
      const profile = await directory.authenticate(user.username, password);
      ok = Boolean(profile) && Boolean(user.ldapId) && profile.ldapId === user.ldapId;
    } catch {
      // Dizin erisilemez: yerel parolaya DUSULMEZ (LDAP kesintisi fallback yapmaz).
      throw err('Dizin servisine ulaşılamadı. İmza doğrulanamadı.', 503, 'SIGNATURE_UNAVAILABLE');
    }
  } else {
    ok = (await verifyPassword(password, user.passwordHash)).ok;
  }

  if (!ok) {
    // Sayac ATOMIK artirilir (esz. yanlis imzalar oku-yaz yarisiyla kilidi atlatamasin);
    // suresi dolmus kilit ayni UPDATE'te sifirlanir. Kilit, DONEN sayaca gore kurulur.
    const now = new Date();
    const [row] = await prisma.$queryRaw`
      UPDATE "User" SET
        "failedAttempts" = CASE WHEN "lockedUntil" IS NOT NULL AND "lockedUntil" <= ${now}
                                THEN 1 ELSE COALESCE("failedAttempts", 0) + 1 END,
        "lockedUntil" = CASE WHEN "lockedUntil" IS NOT NULL AND "lockedUntil" <= ${now}
                             THEN NULL ELSE "lockedUntil" END
      WHERE id = ${user.id}
      RETURNING "failedAttempts"`;
    const failed = Number(row?.failedAttempts ?? 0);
    const lock = failed >= MAX_LOGIN_ATTEMPTS;
    if (lock)
      await prisma.user.update({
        where: { id: user.id },
        data: { lockedUntil: new Date(Date.now() + LOCK_DURATION_MS) },
      });
    if (pid) {
      try {
        await prisma.auditLog.create({
          data: {
            projectId: pid,
            action: 'SIGNATURE_FAILED',
            actor: user.id,
            message: `Elektronik imza doğrulaması başarısız (${user.username})${lock ? '. Hesap kilitlendi' : ''}.`,
          },
        });
      } catch {
        /* audit yazilamadiysa imza reddi yine de gecerli */
      }
    }
    throw err('İmza parolası yanlış.', 401, 'SIGNATURE_INVALID');
  }
  if (user.failedAttempts || user.lockedUntil)
    await prisma.user.update({ where: { id: user.id }, data: { failedAttempts: 0, lockedUntil: null } });
  return { userId: user.id };
}
