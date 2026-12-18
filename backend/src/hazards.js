// ============================================================================
//  hazards.js — Adim 10 (IP-9.7, 09 SK-5): tehlike / risk modulunun SAF cekirdegi
//  (veritabanina dokunmaz; sozlesme 17).
//    * normalizeHazardSettings : risk matrisi (siddet / olasilik olcekleri, hucre ->
//      risk sinifi, kabul edilebilirlik, kabul rolleri), emniyet seviyesi listesi
//      (DAL; varsayilan bos), emniyet gereksinimi olcutu, kabul kurallari.
//    * riskOf                  : (siddet, olasilik) -> sinif + kabul edilebilirlik.
//    * HAZARD_TRANSITIONS      : elle durum gecisleri ('accepted' yalniz kabul ucundan).
//    * mitigationVerification  : onlemin dogrulanmasi BAGLI GEREKSINIMIN dogrulama
//      hukmunden turetilir (Requirement.status: Approved = dogrulandi, Rejected =
//      basarisiz, digerleri = bekliyor); elle yazilmaz.
//    * isSafetyRequirement     : ayar olcutune gore emniyet gereksinimi mi.
// ============================================================================
import { defaultHazardSettings } from './hazardProfiles.js';

export const HAZARD_STATUSES = ['draft', 'open', 'controlled', 'accepted', 'closed', 'obsolete'];
/** Elle gecisler. 'accepted' YALNIZ kabul ucundan (POST …/accept) gelir. */
export const HAZARD_TRANSITIONS = {
  draft: ['open', 'obsolete'],
  open: ['controlled', 'obsolete'],
  controlled: ['open', 'closed', 'obsolete'],
  accepted: ['closed', 'open'],
  closed: ['open'],
  obsolete: ['open'],
};
/** Bu durumlarda tehlikenin icerigi, degerlendirmesi ve baglari degismez (sahip / etiket haric). */
export const HAZARD_LOCKED_STATUSES = new Set(['accepted', 'closed', 'obsolete']);
/** Acik (is bekleyen) durumlar: gorev kutusu "sahibi oldugum acik tehlikeler". */
export const HAZARD_OPEN_STATUSES = ['draft', 'open', 'controlled', 'accepted'];
export const HAZARD_LINK_KINDS = ['mitigation', 'related'];
export const HAZARD_LINK_ENTITY_TYPES = ['requirement', 'testcase'];
export const ASSESSMENT_KINDS = ['initial', 'residual'];
export const ACCEPTABILITY = ['unacceptable', 'requires_acceptance', 'acceptable'];
export const HAZARD_LIMITS = Object.freeze({
  causes: 50,
  textItem: 500,
  list: 500,
  levels: 10,
  classes: 8,
  safetyLevels: 20,
  types: 50,
});
const KEY_RE = /^[a-z][a-z0-9_-]{0,39}$/;
const ROLE_RE = /^[a-z][a-z0-9_-]{0,59}$/;

const fail = (message, field) => {
  throw Object.assign(new Error(message), { status: 400, code: 'INVALID_HAZARD_SETTINGS', extra: { field } });
};

function normLevels(list, field) {
  if (!Array.isArray(list) || list.length < 2 || list.length > HAZARD_LIMITS.levels)
    fail(`${field} 2-${HAZARD_LIMITS.levels} elemanlı dizi olmalı.`, field);
  const keys = new Set();
  return list.map((x, i) => {
    if (!x || typeof x !== 'object') fail(`${field}[${i}] nesne olmalı.`, `${field}[${i}]`);
    if (typeof x.key !== 'string' || !KEY_RE.test(x.key))
      fail(`${field}[${i}].key küçük harf, rakam, _ veya - (en fazla 40).`, `${field}[${i}].key`);
    if (keys.has(x.key)) fail(`${field}: "${x.key}" anahtarı tekrar ediyor.`, `${field}[${i}].key`);
    keys.add(x.key);
    const label = typeof x.label === 'string' ? x.label.trim() : '';
    if (!label || label.length > 80) fail(`${field}[${i}].label 1-80 karakter olmalı.`, `${field}[${i}].label`);
    const description = typeof x.description === 'string' ? x.description.trim().slice(0, 500) : '';
    return { key: x.key, label, rank: i + 1, description };
  });
}

function normClasses(list) {
  const field = 'matrix.classes';
  if (!Array.isArray(list) || list.length < 2 || list.length > HAZARD_LIMITS.classes)
    fail(`${field} 2-${HAZARD_LIMITS.classes} elemanlı dizi olmalı.`, field);
  const keys = new Set();
  return list.map((x, i) => {
    const f = `${field}[${i}]`;
    if (!x || typeof x !== 'object') fail(`${f} nesne olmalı.`, f);
    if (typeof x.key !== 'string' || !KEY_RE.test(x.key)) fail(`${f}.key geçersiz.`, `${f}.key`);
    if (keys.has(x.key)) fail(`${field}: "${x.key}" anahtarı tekrar ediyor.`, `${f}.key`);
    keys.add(x.key);
    const label = typeof x.label === 'string' ? x.label.trim() : '';
    if (!label || label.length > 80) fail(`${f}.label 1-80 karakter olmalı.`, `${f}.label`);
    if (!ACCEPTABILITY.includes(x.acceptability))
      fail(`${f}.acceptability ${ACCEPTABILITY.join(' | ')} olmalı.`, `${f}.acceptability`);
    const roles = x.acceptanceRoles === undefined ? [] : x.acceptanceRoles;
    if (!Array.isArray(roles) || roles.length > 20 || roles.some((r) => typeof r !== 'string' || !ROLE_RE.test(r)))
      fail(`${f}.acceptanceRoles rol anahtarı dizisi olmalı.`, `${f}.acceptanceRoles`);
    const color = typeof x.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(x.color) ? x.color : null;
    return {
      key: x.key,
      label,
      rank: i + 1,
      acceptability: x.acceptability,
      acceptanceRoles: [...new Set(roles)],
      ...(color ? { color } : {}),
    };
  });
}

function normMatrix(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) fail('matrix nesne olmalı.', 'matrix');
  const severities = normLevels(m.severities, 'matrix.severities');
  const probabilities = normLevels(m.probabilities, 'matrix.probabilities');
  const classes = normClasses(m.classes);
  const classKeys = new Set(classes.map((c) => c.key));
  if (!m.cells || typeof m.cells !== 'object' || Array.isArray(m.cells))
    fail('matrix.cells nesne olmalı.', 'matrix.cells');
  const cells = {};
  for (const s of severities)
    for (const p of probabilities) {
      const k = `${s.key}|${p.key}`;
      const v = m.cells[k];
      if (!classKeys.has(v)) fail(`matrix.cells["${k}"] tanımlı bir risk sınıfı olmalı.`, `matrix.cells.${k}`);
      cells[k] = v;
    }
  for (const k of Object.keys(m.cells))
    if (!(k in cells)) fail(`matrix.cells["${k.slice(0, 80)}"] ölçeklerde yok.`, 'matrix.cells');
  return { severities, probabilities, classes, cells };
}

/**
 * Ayar girdisini dogrular ve tam bicime getirir. `input` kismi olabilir; eksik
 * alanlar `base`'den (varsayilan: profil varsayilani) gelir.
 * @throws 400 INVALID_HAZARD_SETTINGS { field }
 */
export function normalizeHazardSettings(input, base = defaultHazardSettings()) {
  const src = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const merged = { ...base, ...src };
  const matrix = normMatrix(src.matrix === undefined ? base.matrix : src.matrix);
  const sl = merged.safetyLevels ?? [];
  if (!Array.isArray(sl) || sl.length > HAZARD_LIMITS.safetyLevels)
    fail(`safetyLevels en fazla ${HAZARD_LIMITS.safetyLevels} elemanlı dizi olmalı.`, 'safetyLevels');
  const slKeys = new Set();
  const safetyLevels = sl.map((x, i) => {
    if (!x || typeof x.key !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,19}$/.test(x.key))
      fail(`safetyLevels[${i}].key geçersiz (harf/rakam, en fazla 20).`, `safetyLevels[${i}].key`);
    if (slKeys.has(x.key)) fail(`safetyLevels: "${x.key}" tekrar ediyor.`, `safetyLevels[${i}].key`);
    slKeys.add(x.key);
    const label = typeof x.label === 'string' && x.label.trim() ? x.label.trim().slice(0, 80) : x.key;
    const labelEn = typeof x.labelEn === 'string' && x.labelEn.trim() ? x.labelEn.trim().slice(0, 80) : undefined;
    return { key: x.key, label, ...(labelEn ? { labelEn } : {}), rank: i + 1 };
  });
  const types = merged.safetyRequirementTypes ?? [];
  if (
    !Array.isArray(types) ||
    types.length > HAZARD_LIMITS.types ||
    types.some((t) => typeof t !== 'string' || !t.trim() || t.length > 100)
  )
    fail('safetyRequirementTypes madde tipi anahtarı dizisi olmalı.', 'safetyRequirementTypes');
  const attr = merged.safetyRequirementAttribute ?? null;
  if (attr !== null && (typeof attr !== 'string' || !/^[\p{L}\p{N}_-]{1,100}$/u.test(attr)))
    fail('safetyRequirementAttribute öznitelik anahtarı ya da null olmalı.', 'safetyRequirementAttribute');
  const acc = merged.acceptance ?? {};
  if (typeof acc !== 'object' || Array.isArray(acc)) fail('acceptance nesne olmalı.', 'acceptance');
  for (const k of ['requireSignature', 'fourEyes'])
    if (acc[k] !== undefined && typeof acc[k] !== 'boolean')
      fail(`acceptance.${k} true/false olmalı.`, `acceptance.${k}`);
  return {
    matrix,
    safetyLevels,
    safetyRequirementTypes: [...new Set(types.map((t) => t.trim()))],
    safetyRequirementAttribute: attr,
    acceptance: { requireSignature: Boolean(acc.requireSignature), fourEyes: Boolean(acc.fourEyes) },
  };
}

/** Saklanan ayar (NULL = varsayilan) -> tam ayar. Bozuk saklanan veri varsayilana duser. */
export function effectiveHazardSettings(stored, profile = null) {
  // Kaydedilmis ayar profilden bagimsizdir (degismez); yalniz NULL / bozuk ayar profil varsayilanini alir.
  if (!stored) return normalizeHazardSettings(null, defaultHazardSettings(profile));
  try {
    return normalizeHazardSettings(stored);
  } catch {
    return normalizeHazardSettings(null, defaultHazardSettings(profile));
  }
}

/** (siddet, olasilik) -> risk sinifi. Bilinmeyen anahtar: 400 INVALID_RISK. */
export function riskOf(settings, severity, probability) {
  const m = settings.matrix;
  const s = m.severities.find((x) => x.key === severity);
  const p = m.probabilities.find((x) => x.key === probability);
  if (!s || !p)
    throw Object.assign(new Error('Şiddet ya da olasılık anahtarı risk matrisinde yok.'), {
      status: 400,
      code: 'INVALID_RISK',
      extra: { severities: m.severities.map((x) => x.key), probabilities: m.probabilities.map((x) => x.key) },
    });
  const c = m.classes.find((x) => x.key === m.cells[`${s.key}|${p.key}`]);
  return { severity: s, probability: p, riskClass: c };
}

export const classOf = (settings, key) => settings.matrix.classes.find((c) => c.key === key) || null;

/**
 * Tek onlem bagi icin turetilmis dogrulama durumu (gereksinimin dogrulama ekseninden).
 * @param {{status?:string}|null} req  null = gereksinim cop kutusunda / yok
 */
export function linkVerification(req) {
  if (!req) return 'missing';
  if (req.status === 'Approved') return 'verified';
  if (req.status === 'Rejected') return 'failed';
  return 'pending';
}

/**
 * Tehlikenin onlem dogrulamasi (turetilir): 'none' (onlem yok) | 'failed' (biri basarisiz)
 * | 'verified' (hepsi dogrulandi) | 'partial' (bir kismi) | 'pending' (hicbiri).
 * `missing` (cop kutusundaki) onlem sayilmaz.
 */
export function mitigationVerification(states) {
  const live = states.filter((s) => s !== 'missing');
  if (!live.length) return 'none';
  if (live.includes('failed')) return 'failed';
  const v = live.filter((s) => s === 'verified').length;
  if (v === live.length) return 'verified';
  return v ? 'partial' : 'pending';
}

/** Ayara gore emniyet gereksinimi mi (tip anahtari ya da dogru-degerli oznitelik). */
export function isSafetyRequirement(settings, req) {
  if (settings.safetyRequirementTypes.includes(req.type)) return true;
  const k = settings.safetyRequirementAttribute;
  if (!k) return false;
  const v = req.attributes && typeof req.attributes === 'object' ? req.attributes[k] : undefined;
  if (typeof v === 'string') return ['true', 'evet', 'yes', '1', 'e', 'x'].includes(v.trim().toLocaleLowerCase('tr'));
  return v === true || v === 1;
}

export const safetyCriteriaConfigured = (settings) =>
  settings.safetyRequirementTypes.length > 0 || Boolean(settings.safetyRequirementAttribute);

/**
 * Ayar degisikliginin kullanimdaki anahtarlari kaldirip kaldirmadigi.
 * @param {object} next yeni ayar
 * @param {{severities:Set,probabilities:Set,classes:Set,safetyLevels:Set}} used kullanilan anahtarlar
 * @returns {{severities:string[],probabilities:string[],classes:string[],safetyLevels:string[]}}
 */
export function removedInUse(next, used) {
  const has = (list) => new Set(list.map((x) => x.key));
  const sev = has(next.matrix.severities);
  const prob = has(next.matrix.probabilities);
  const cls = has(next.matrix.classes);
  const sl = has(next.safetyLevels);
  return {
    severities: [...used.severities].filter((k) => !sev.has(k)),
    probabilities: [...used.probabilities].filter((k) => !prob.has(k)),
    classes: [...used.classes].filter((k) => !cls.has(k)),
    safetyLevels: [...used.safetyLevels].filter((k) => !sl.has(k)),
  };
}

const HAZARD_CODE_RE = /^HZ-\d{3,}$/;
export const hazardCode = (seq) => `HZ-${String(seq).padStart(3, '0')}`;
export const isHazardCode = (s) => HAZARD_CODE_RE.test(String(s || ''));

/** Metin listesi (neden / etki): her eleman 1..500 karakter, en fazla 50. */
export function normTextList(v, field) {
  if (v === undefined) return undefined;
  if (v === null) return [];
  if (!Array.isArray(v) || v.length > HAZARD_LIMITS.causes)
    throw Object.assign(new Error(`${field} en fazla ${HAZARD_LIMITS.causes} elemanlı metin dizisi olmalı.`), {
      status: 400,
      code: 'INVALID_FIELD',
      extra: { field },
    });
  const out = [];
  for (const x of v) {
    if (typeof x !== 'string')
      throw Object.assign(new Error(`${field} elemanları metin olmalı.`), {
        status: 400,
        code: 'INVALID_FIELD',
        extra: { field },
      });
    const t = x.trim();
    if (!t) continue;
    if (t.length > HAZARD_LIMITS.textItem)
      throw Object.assign(new Error(`${field} elemanı en fazla ${HAZARD_LIMITS.textItem} karakter.`), {
        status: 400,
        code: 'INVALID_FIELD',
        extra: { field },
      });
    out.push(t);
  }
  return out;
}
