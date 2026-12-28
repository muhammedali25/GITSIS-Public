import { randomBytes } from 'node:crypto';
import { grantedRoleKeys, ROLE_ROWS } from './userRoles.js';

const rejected = () =>
  Object.assign(new Error('ldap_account_rejected'), { status: 403, code: 'ldap_account_rejected' });

// Directory-owned identity and application-owned roles/activation and
// ProjectMember rows stay separate. Never auto-link by username or email.
export async function syncDirectoryUser(prisma, profile, hashPassword, { create = true } = {}) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.user.findUnique({ where: { ldapId: profile.ldapId }, include: { roleRows: ROLE_ROWS } });
    const named = await tx.user.findUnique({ where: { username: profile.username } });
    if (named && named.id !== existing?.id) throw rejected();
    if (existing && (existing.authProvider !== 'ldap' || !existing.isActive)) throw rejected();
    if (!existing && !create) throw rejected();
    // Directory mappings initialize the role once. Existing roles are managed
    // by the admin; login/refresh must never overwrite a concurrent assignment.
    const keys = existing ? grantedRoleKeys(existing) : [profile.roleKey].filter(Boolean);
    const role = await tx.systemRole.findFirst({ where: { key: { in: keys }, isActive: true } });
    if (!role) throw rejected();
    const data = {
      username: profile.username,
      name: profile.name,
      initials: profile.name
        .split(/\s+/)
        .map((w) => w[0] || '')
        .join('')
        .slice(0, 2)
        .toUpperCase(),
      ldapDn: profile.ldapDn,
      ldapSyncedAt: new Date(),
    };
    if (existing) {
      return tx.user.update({
        where: { id: existing.id },
        data,
      });
    }
    return tx.user.create({
      data: {
        ...data,
        roleKey: role.key,
        role: role.name,
        roleRows: { create: { roleKey: role.key, isPrimary: true } },
        authProvider: 'ldap',
        ldapId: profile.ldapId,
        // An unreachable random local secret, not the LDAP password. Local
        // authentication also explicitly rejects authProvider='ldap'.
        passwordHash: await hashPassword(randomBytes(48).toString('base64url')),
      },
    });
  });
}
