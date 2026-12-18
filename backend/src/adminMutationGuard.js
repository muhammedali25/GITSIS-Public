import { PASSWORD_CHANGE_REQUIRED, SESSION_REVOKED } from './auth.js';
import { bad } from './chainCommon.js';
import { loadPasswordPolicy, passwordAge } from './passwordPolicy.js';

// Call on the mutation's transaction after its advisory lock. Keep the account
// and role locked through commit, and check expiry after acquiring both row locks.
export async function assertCurrentAdmin(tx, auth, denialCode = 'PERMISSION_DENIED') {
  const adminRequired = () => bad('Bu işlem yalnızca Admin tarafından yapılabilir.', 403, denialCode);
  if (auth?.roleKey !== 'admin') throw adminRequired();
  const [user] = await tx.$queryRaw`SELECT "isActive", "roleKey", "tokenVersion", "authProvider", "lockedUntil",
    "mustChangePassword", "passwordChangedAt", "createdAt" FROM "User" WHERE id = ${auth.userId} FOR SHARE`;
  if (!user?.isActive) throw bad('Kimlik doğrulama gerekli.', 401);
  if (user.tokenVersion !== (auth.tv ?? 0)) throw bad('Oturum sonlandırıldı.', 401, SESSION_REVOKED);
  if (user.roleKey !== 'admin') throw adminRequired();
  const [role] = await tx.$queryRaw`SELECT key FROM "SystemRole" WHERE key = 'admin' AND "isActive" FOR SHARE`;
  if (!role) throw adminRequired();
  const passwordPolicy = await loadPasswordPolicy(tx);
  const now = new Date();
  if (!Number.isFinite(auth.exp) || auth.exp * 1000 <= now.getTime()) throw bad('Oturumun süresi doldu.', 401);
  if (user.lockedUntil > now) throw bad('Hesap geçici olarak kilitli.', 423, 'account_locked');
  if (user.authProvider === 'local' && (user.mustChangePassword || passwordAge(passwordPolicy, user, now).expired))
    throw bad('Parolanızı değiştirin.', 403, PASSWORD_CHANGE_REQUIRED);
  return user;
}
