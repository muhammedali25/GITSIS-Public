// Directory access is isolated from Passport and persistence. Each operation
// owns its connection; a user's bind must never change another request's bind.
import { Client } from 'ldapts';
import { readFileSync } from 'node:fs';

const error = (code, status = 503) => Object.assign(new Error(code), { code, status });
const attributeName = /^[a-zA-Z][a-zA-Z0-9;-]*$/;

export function readLdapConfig(env = process.env) {
  const provider = env.AUTH_PROVIDER || 'local';
  if (!['local', 'ldap'].includes(provider)) throw new Error('AUTH_PROVIDER must be local or ldap');
  if (provider === 'local') return { enabled: false, localUsers: [] };
  const required = (key) => {
    if (!env[key]?.trim()) throw new Error(`${key} is required when AUTH_PROVIDER=ldap`);
    return env[key];
  };
  const url = new URL(required('LDAP_URL'));
  if (
    !['ldap:', 'ldaps:'].includes(url.protocol) ||
    !url.hostname ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !['', '/'].includes(url.pathname)
  ) {
    throw new Error('LDAP_URL must contain only ldap(s)://host:port');
  }
  const startTLS = env.LDAP_START_TLS === 'true';
  if (url.protocol === 'ldaps:' && startTLS) throw new Error('Use LDAPS or StartTLS, not both');
  if (
    url.protocol !== 'ldaps:' &&
    !startTLS &&
    !(env.NODE_ENV !== 'production' && env.LDAP_ALLOW_INSECURE === 'true')
  ) {
    throw new Error('LDAP requires LDAPS or StartTLS (plaintext is allowed only for explicit non-production tests)');
  }
  const attr = (key, fallback) => {
    const value = env[key] || fallback;
    if (value && !attributeName.test(value)) throw new Error(`Invalid ${key}`);
    return value;
  };
  const number = (key, fallback) => {
    const value = Number(env[key] || fallback);
    if (!Number.isInteger(value) || value < 100 || value > 30000) throw new Error(`Invalid ${key}`);
    return value;
  };
  const map = (key) => {
    const value = JSON.parse(env[key] || '{}');
    if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error(`Invalid ${key}`);
    return value;
  };
  const roleMap = map('LDAP_GROUP_ROLE_MAP');
  if (Object.entries(roleMap).some(([group, role]) => !group.trim() || typeof role !== 'string' || !role.trim())) {
    throw new Error('Invalid LDAP_GROUP_ROLE_MAP');
  }
  // AUTH-33: varsayilan rol (hicbir gruba eslenmeyen dizin kullanicisi) admin
  // olamaz — admin ancak ACIK bir grup eslemesiyle verilir.
  if (String(env.LDAP_DEFAULT_ROLE || '').trim() === 'admin') throw new Error('LDAP_DEFAULT_ROLE cannot be admin');
  const searchFilter = env.LDAP_SEARCH_FILTER || '(&(objectClass=user)(sAMAccountName={{username}}))';
  if (!searchFilter.includes('{{username}}')) throw new Error('LDAP_SEARCH_FILTER must contain {{username}}');
  return {
    enabled: true,
    url: url.toString(),
    startTLS,
    baseDn: required('LDAP_BASE_DN'),
    bindDn: required('LDAP_BIND_DN'),
    bindPassword: required('LDAP_BIND_PASSWORD'),
    searchFilter,
    usernameAttribute: attr('LDAP_USERNAME_ATTRIBUTE', 'sAMAccountName'),
    idAttribute: attr('LDAP_ID_ATTRIBUTE', 'objectGUID'),
    nameAttribute: attr('LDAP_NAME_ATTRIBUTE', 'displayName'),
    groupAttribute: attr('LDAP_GROUP_ATTRIBUTE', 'memberOf'),
    roleMap,
    defaultRole: env.LDAP_DEFAULT_ROLE || 'developer',
    localUsers: (env.LDAP_LOCAL_USERS || '')
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean),
    timeout: number('LDAP_TIMEOUT_MS', 5000),
    connectTimeout: number('LDAP_CONNECT_TIMEOUT_MS', 5000),
    tlsOptions: {
      minVersion: 'TLSv1.2',
      rejectUnauthorized: true,
      ...(env.LDAP_CA_FILE ? { ca: [readFileSync(env.LDAP_CA_FILE)] } : {}),
    },
  };
}

// RFC 4515 assertion-value escaping. Templates and attribute names are trusted
// server configuration; credentials are never interpolated as filter syntax.
export function escapeLdapFilter(value) {
  return value.replace(/[\\*()\0]/g, (c) => `\\${c.charCodeAt(0).toString(16).padStart(2, '0')}`);
}

function values(entry, key) {
  const actual = Object.keys(entry).find((k) => k.toLowerCase() === key.toLowerCase());
  const value = actual ? entry[actual] : undefined;
  return value == null ? [] : Array.isArray(value) ? value : [value];
}

export function directoryProfile(entry, config) {
  const single = (key) => {
    const all = values(entry, key);
    if (all.length !== 1) throw error('ldap_invalid_profile', 403);
    return all[0];
  };
  const rawId = single(config.idAttribute);
  const id = Buffer.isBuffer(rawId) ? rawId.toString('base64') : String(rawId).trim();
  const username = String(single(config.usernameAttribute)).trim().toLowerCase();
  if (!id || !username || username.length > 128 || !entry.dn) throw error('ldap_invalid_profile', 403);
  const flags = values(entry, 'userAccountControl');
  if (config.idAttribute.toLowerCase() === 'objectguid' && flags.length !== 1) throw error('ldap_invalid_profile', 403);
  if (flags.length > 1 || (flags.length && !/^\d+$/.test(String(flags[0])))) throw error('ldap_invalid_profile', 403);
  const uac = Number(flags[0] || 0);
  const computed = Number(values(entry, 'msDS-User-Account-Control-Computed')[0] || 0);
  if (uac & 2 || computed & 16 || computed & 8388608) throw error('ldap_account_disabled', 403);
  const expires = String(values(entry, 'accountExpires')[0] || '0');
  if (/^\d+$/.test(expires) && expires !== '0' && expires !== '9223372036854775807') {
    if (BigInt(expires) / 10000n - 11644473600000n <= BigInt(Date.now())) throw error('ldap_account_expired', 403);
  }
  const groups = new Set(values(entry, config.groupAttribute).map((g) => String(g).trim().toLowerCase()));
  const roles = new Set(
    Object.entries(config.roleMap)
      .filter(([g]) => groups.has(g.trim().toLowerCase()))
      .map(([, role]) => role),
  );
  // Conflicting mappings require the administrator to make an explicit choice;
  // directory order must not decide whether someone becomes PM or admin.
  if (roles.size > 1) throw error('ldap_ambiguous_role', 403);
  const roleKey = [...roles][0] || config.defaultRole;
  const name = String(values(entry, config.nameAttribute)[0] || username).trim() || username;
  return {
    ldapId: `${config.idAttribute.toLowerCase()}:${id}`,
    ldapDn: entry.dn,
    username,
    name,
    roleKey,
  };
}

export function createDirectory(config, clientFactory = (opts) => new Client(opts)) {
  const makeClient = () =>
    clientFactory({
      url: config.url,
      timeout: config.timeout,
      connectTimeout: config.connectTimeout,
      ...(config.url.startsWith('ldaps:') ? { tlsOptions: config.tlsOptions } : {}),
    });
  async function lookup(username, password, expectedUser) {
    if (!config.enabled) throw error('ldap_disabled');
    if (
      !expectedUser &&
      (typeof username !== 'string' ||
        !username.trim() ||
        username.length > 128 ||
        typeof password !== 'string' ||
        !password.length)
    ) {
      return null; // Empty passwords must never trigger an anonymous LDAP bind.
    }
    const client = makeClient();
    let userBind = false;
    try {
      if (config.startTLS) await client.startTLS(config.tlsOptions);
      await client.bind(config.bindDn, config.bindPassword);
      const { searchEntries, searchReferences } = await client.search(
        expectedUser ? expectedUser.ldapDn : config.baseDn,
        {
          scope: expectedUser ? 'base' : 'sub',
          filter: config.searchFilter.replaceAll(
            '{{username}}',
            escapeLdapFilter(expectedUser ? expectedUser.username : username.trim()),
          ),
          sizeLimit: 2,
          timeLimit: Math.ceil(config.timeout / 1000),
          attributes: [
            ...new Set(
              [
                config.idAttribute,
                config.usernameAttribute,
                config.nameAttribute,
                config.groupAttribute,
                'userAccountControl',
                'msDS-User-Account-Control-Computed',
                'accountExpires',
              ].filter(Boolean),
            ),
          ],
          explicitBufferAttributes: config.idAttribute.toLowerCase() === 'objectguid' ? [config.idAttribute] : [],
        },
      );
      if (searchReferences?.length || searchEntries.length !== 1) return null;
      const profile = directoryProfile(searchEntries[0], config);
      if (expectedUser) return profile.ldapId === expectedUser.ldapId ? profile : null;
      userBind = true;
      await client.bind(profile.ldapDn, password);
      return profile;
    } catch (e) {
      if (userBind && Number(e.code) === 49) return null;
      if (expectedUser && Number(e.code) === 32) return null;
      if (e.status === 403) throw e;
      // Never forward server diagnostics, DNs or bind credentials to a client/log.
      throw error('ldap_unavailable');
    } finally {
      await client.unbind().catch(() => {});
    }
  }
  return {
    authenticate: (username, password) => lookup(username, password),
    refresh: (user) => lookup(null, null, user),
    // Tests the validated admin configuration with a service bind and a
    // base-DN read, without fetching user attributes or binding as a user.
    testConnection: async () => {
      if (!config.enabled) throw error('ldap_disabled', 400);
      const client = makeClient();
      try {
        if (config.startTLS) await client.startTLS(config.tlsOptions);
        await client.bind(config.bindDn, config.bindPassword);
        const { searchEntries, searchReferences } = await client.search(config.baseDn, {
          scope: 'base',
          filter: '(objectClass=*)',
          attributes: ['1.1'],
          sizeLimit: 1,
          timeLimit: Math.ceil(config.timeout / 1000),
        });
        if (searchEntries.length !== 1 || searchReferences?.length) throw error('ldap_unavailable');
      } catch {
        throw error('ldap_unavailable');
      } finally {
        await client.unbind().catch(() => {});
      }
    },
  };
}

export const ldapConfig = readLdapConfig();
export const ldapDirectory = createDirectory(ldapConfig);
