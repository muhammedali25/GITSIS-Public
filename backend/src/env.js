// ============================================================================
//  env.js — OPS-15: Docker'siz gelistirme akisi (`pnpm run dev`) backend/.env
//  dosyasini yukler. server.js'in ILK import'udur: auth.js gibi modullerin
//  import aninda okudugu degiskenlerden (JWT_SECRET...) ONCE calismalidir.
//
//  Kurallar:
//   - Yalniz NODE_ENV production DEGILKEN (uretimde sirlar ortamdan/compose'dan gelir).
//   - Kabukta/ortamda zaten tanimli degiskenler EZILMEZ (12-factor: env > dosya).
//   - Dosya yoksa sessizce gecilir; okunamazsa uyari, cokme yok.
//   - ENV_FILE ile baska bir dosya gosterilebilir.
// ============================================================================
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function parseEnvFile(text) {
  const out = {};
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let val = m[2];
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    } else {
      val = val.replace(/\s+#.*$/, '');
    }
    out[m[1]] = val;
  }
  return out;
}

export function loadDevEnv(env = process.env, file = env.ENV_FILE) {
  if (env.NODE_ENV === 'production') return [];
  const target = file || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.env');
  if (!existsSync(target)) return [];
  let parsed;
  try {
    parsed = parseEnvFile(readFileSync(target, 'utf8'));
  } catch (e) {
    console.warn(`[env] ${target} okunamadi: ${e?.code || e?.message}`);
    return [];
  }
  const loaded = [];
  for (const [k, v] of Object.entries(parsed)) {
    if (env[k] === undefined && v !== '') {
      env[k] = v;
      loaded.push(k);
    }
  }
  return loaded;
}

loadDevEnv();
