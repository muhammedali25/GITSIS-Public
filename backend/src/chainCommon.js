// ============================================================================
//  chainCommon.js — Faz 1 (belge zinciri) modullerinin ortak yardimcilari.
//  server.js'e dokunmadan ayni kurallar: istek kapsamli Prisma (db.js), proje
//  kilidi altinda transaction (baselines.lockProject — server.js projectTx ile
//  ayni kilit), ayni transaction'da denetim satiri, makine-okur hata kodlari.
// ============================================================================
import { createPrismaClient } from './db.js';
import { lockProject } from './baselines.js';
import { finalizeProjectTx } from './txHooks.js';
import { getScopeValue } from './access.js';
import { logger } from './logger.js';
import { userPermissions, permits, resolveRequestRole, isProjectLead } from './permissions.js';
import { STATUS, VERIFICATION_METHOD } from './constants.js';
import { nextTextIdBatch } from './idGen.js';
import { allocatePartNo, PART_NO_AUDIT_FIELD } from './partNo.js';
import { ensurePrimaryLinkTx } from './hierarchy.js';
import { resolveProjectRole } from './projectRoles.js';
import { getModel } from './dataModel.js';
import { labelOf } from './label.js';
import { requireReason } from './reason.js';
import { bulkBatchStore, batchTag } from './batchContext.js';

export const prisma = createPrismaClient();
export { labelOf, isProjectLead, resolveRequestRole };

/** Hata: { status, code?, ...extra } — extra yanit govdesine eklenir. */
export const bad = (message, status = 400, code, extra) =>
  Object.assign(new Error(message), { status, ...(code ? { code } : {}), ...(extra ? { extra } : {}) });

// PostgreSQL protects indirect writes (imports, bulk edits). Never expose driver text.
export function qdmsWriteError(e) {
  if ([e?.meta?.database_error, e?.meta?.message, e?.message].some((s) => s?.includes?.('EURO_OFFICE_NATIVE')))
    return bad('Bu dokümanı klasik metin editöründe yeniden açın.', 409, 'EURO_OFFICE_NATIVE');
  if (!['P2004', 'P2010', 'P2019', '23514'].includes(e?.code) && e?.name !== 'PrismaClientUnknownRequestError')
    return null;
  const reason = [e?.meta?.database_error, e?.meta?.message, e?.message]
    .join(' ')
    .match(/\bQDMS_(OWNER_ONLY|CONTENT_LOCKED|MANAGED|COMMENT_CLOSED)\b/)?.[0];
  if (!reason) return null;
  return bad('Belge süreci bu değişikliğe izin vermiyor.', reason === 'QDMS_OWNER_ONLY' ? 403 : 409, reason);
}

export function fail(res, e) {
  e = qdmsWriteError(e) ?? e;
  if (e?.code === 'P2002') return res.status(409).json({ error: 'Kayıt zaten mevcut.', code: 'UNIQUE_VIOLATION' });
  if (e?.code === 'P2025') return res.status(404).json({ error: 'Kayıt bulunamadı.', code: 'NOT_FOUND' });
  const status = Number.isInteger(e?.status) && e.status >= 400 && e.status < 600 ? e.status : 500;
  if (status >= 500) {
    logger.error('api.unhandled_error', {
      requestId: res.req?.id,
      method: res.req?.method,
      path: String(res.req?.originalUrl || '').split('?')[0],
      userId: res.req?.auth?.userId ?? null,
      err: e,
    });
    return res.status(status).json({ error: 'Sunucu hatası.' });
  }
  const body = { error: e?.message || 'Geçersiz istek.' };
  // Adim 10: imza kilidi (signature.js 423 'account_locked') da kodunu tasir (giris ile ayni kod).
  if (typeof e?.code === 'string' && (/^[A-Z][A-Z0-9_]+$/.test(e.code) || e.code === 'account_locked'))
    body.code = e.code;
  if (e?.currentVersion !== undefined) body.currentVersion = e.currentVersion;
  if (e?.holder) body.holder = e.holder;
  if (e?.extra && typeof e.extra === 'object') Object.assign(body, e.extra);
  if (e?.status === 423 && e?.retryAfterSec) res.setHeader('Retry-After', String(e.retryAfterSec));
  return res.status(status).json(body);
}

export const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => fail(res, e));

const TX_OPTIONS = { maxWait: 15000, timeout: 120000 };
/** A read-committed project transaction on the caller's Prisma client. */
export function projectTxFor(db, pid, fn) {
  return db.$transaction(async (tx) => {
    await lockProject(tx, pid);
    const out = await fn(tx);
    await finalizeProjectTx(tx);
    return out;
  }, TX_OPTIONS);
}

/** Proje kilidi (pg_advisory_xact_lock) altinda tek transaction. */
export async function projectTx(pid, fn, isolationLevel) {
  if (!isolationLevel || isolationLevel === 'ReadCommitted') return projectTxFor(prisma, pid, fn);
  // A repeatable snapshot begins at the first SELECT. Never retain a snapshot taken
  // before a competing project writer released its lock. Wait, then start a new one.
  const busy = Symbol('project transaction busy');
  const deadline = Date.now() + TX_OPTIONS.timeout;
  do {
    const result = await prisma.$transaction(
      async (tx) => {
        const [lock] = await tx.$queryRaw`SELECT pg_try_advisory_xact_lock(hashtext(${pid})) AS held`;
        if (!lock.held) return busy;
        const actor = getScopeValue('readerId');
        if (actor) await tx.$executeRaw`SELECT set_config('gitsis.actor', ${actor}, true)`;
        const out = await fn(tx);
        await finalizeProjectTx(tx);
        return out;
      },
      { ...TX_OPTIONS, isolationLevel },
    );
    if (result !== busy) return result;
    await prisma.$transaction((tx) => lockProject(tx, pid), TX_OPTIONS);
  } while (Date.now() < deadline);
  throw bad('Proje değişiyor. Yenileyin.', 409, 'SOURCE_SCOPE_CHANGED');
}

export const actorOf = (req) => req.auth?.userId ?? null;

// Taşıma, birleştirme ve geri yükleme HTTP isteği yerine aktör kimliğini
// alır. Proje kilidinden sonra geçerli rolü ve görünür uçları kullan.
export async function traceWriteAccessTx(tx, pid, actor) {
  const role = actor ? await resolveProjectRole(tx, pid, actor) : null;
  const perms = role?.user?.isActive && role.user.roleKey !== 'admin' ? role.permissions : {};
  const model = await getModel(tx, pid);
  const isPM = !!role?.isProjectLead && permits(perms, 'read');
  const { linkPermitted } = await import('./linkOps.js');
  const component = (r) =>
    r.kind === 'glossary' ? null : model.componentKeyOf(r.kind === 'test' ? 'testcase' : 'requirement', r.node.type);
  const issue = (from, to, type) => {
    if (!from || !to || ![from, to].every((r) => permits(perms, 'read', component(r)))) return 'missing_end';
    if (!model.validateLink(from.node, to.node, type, to.kind, { fromKind: from.kind, forCreate: true }).ok)
      return 'invalid';
    if (!isPM && (from.node.locked || to.node.locked)) return 'locked';
    return linkPermitted(perms, model.linkType(type), from, to) ? null : 'forbidden';
  };
  return { model, isPM, issue, perms, role };
}

/** Gerekce zorunlu (reason.js) — hata makine-okur kod tasir. */
export function reasonOf(req, label) {
  try {
    return requireReason(req, label ? { label } : undefined);
  } catch (e) {
    throw bad(e.message, 400, 'REASON_REQUIRED');
  }
}

export function audit(tx, pid, entry) {
  // 7a: toplu islem baglami (batchContext.js) varsa mesaja "[toplu:<kimlik>]" eklenir (server.js audit ile ayni).
  const batch = bulkBatchStore.getStore();
  const data = { projectId: pid, ...entry, actor: entry.actor ?? null };
  if (batch?.batchId && data.message && !data.message.includes(batchTag(batch.batchId)))
    data.message = `${data.message} ${batchTag(batch.batchId)}`;
  return tx.auditLog.create({ data });
}

const AUDIT_VALUE_MAX = 2000;
export function auditValue(v) {
  if (v === undefined || v === null) return null;
  const text = typeof v === 'string' ? v : JSON.stringify(v);
  return text.length > AUDIT_VALUE_MAX ? `${text.slice(0, AUDIT_VALUE_MAX)}…` : text;
}

/** Izin yoksa 403 PERMISSION_DENIED. componentKey dizi olabilir (biri yeterli). */
export async function assertPerm(req, key, componentKey = null, message) {
  const perms = await userPermissions(prisma, req);
  const comps = Array.isArray(componentKey) ? componentKey : [componentKey];
  if (!comps.some((c) => permits(perms, key, c ?? null))) {
    // 07-belge-onayi: belge hakki (duzenleyen / onaydaki onaylayan) cagiranca tanindiysa gecer.
    if (req?.documentGrant?.has?.(key)) return;
    throw bad(message || `Bu işlem için yetkiniz yok (${key}).`, 403, 'PERMISSION_DENIED');
  }
}
export async function hasPerm(req, key, componentKey = null) {
  return permits(await userPermissions(prisma, req), key, componentKey) || Boolean(req?.documentGrant?.has?.(key));
}
/** Ara katman: izin anahtari (bilesensiz). */
export const perm = (key) => (req, res, next) =>
  assertPerm(req, key).then(
    () => next(),
    (e) => fail(res, e),
  );

export async function authorNameOf(req, db = prisma) {
  const id = req.auth?.userId;
  if (!id) return 'unknown';
  const u = await db.user.findUnique({ where: { id }, select: { name: true, username: true } });
  return (u?.name || '').trim() || u?.username || id;
}

/** V4 (sahip karari 7): yeni belge 1.0 ile baslar. Mevcut belgelerin etiketine dokunulmaz. */
export const DEFAULT_DOCUMENT_VERSION_LABEL = '1.0';

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const assertUuid = (v, label = 'id') => {
  if (typeof v !== 'string' || !UUID_RE.test(v)) throw bad(`${label} geçerli bir kimlik olmalı.`, 400, 'INVALID_ID');
  return v;
};
export function optString(v, label, max = 500) {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== 'string') throw bad(`${label} metin olmalı.`, 400, 'INVALID_FIELD');
  const t = v.trim();
  if (t.length > max) throw bad(`${label} en fazla ${max} karakter olabilir.`, 400, 'INVALID_FIELD');
  return t;
}

// --- Dogrulama yontemi (IP-1.9) ------------------------------------------------
//  Kararli anahtarlar: T (Test) | D (Gosterim) | A (Analiz) | C (Uygunluk Belgesi) | I (Muayene).
//  Bir gereksinim BIR YA DA BIRKAC yontem tasiyabilir; saklanan deger anahtarlarin kanonik sirada
//  (PLANNED_METHODS) virgulle birlesimidir: "T", "T,A", "D,C,I". Tek degerli eski kayitlar aynen gecerlidir.
//  Gosterim kodlari dile gore degisir (TR: T, G, A, UB, M — EN: T, D, A, CoC, I); anahtarlar degismez.
export const PLANNED_METHODS = ['T', 'D', 'A', 'C', 'I'];
export const METHOD_LABELS = {
  T: { tr: 'Test', en: 'Test' },
  D: { tr: 'Gösterim', en: 'Demonstration' },
  A: { tr: 'Analiz', en: 'Analysis' },
  C: { tr: 'Uygunluk Belgesi', en: 'Certificate of Conformance' },
  I: { tr: 'Muayene', en: 'Inspection' },
};
export const METHOD_CODES = {
  T: { tr: 'T', en: 'T' },
  D: { tr: 'G', en: 'D' },
  A: { tr: 'A', en: 'A' },
  C: { tr: 'UB', en: 'CoC' },
  I: { tr: 'M', en: 'I' },
};
const METHOD_OF_TEST = {
  [VERIFICATION_METHOD.TEST]: 'T',
  [VERIFICATION_METHOD.ANALYSIS]: 'A',
  [VERIFICATION_METHOD.DEMONSTRATION]: 'D',
  [VERIFICATION_METHOD.INSPECTION]: 'I',
};
export const methodKeyOfTest = (m) => METHOD_OF_TEST[m] || null;
const TEST_OF_METHOD = Object.fromEntries(Object.entries(METHOD_OF_TEST).map(([name, key]) => [key, name]));
/** Yontem anahtari -> test dogrulama yontemi adi (C icin karsilik yoktur). */
export const testMethodOfKey = (k) => TEST_OF_METHOD[k] || null;

const METHOD_ERROR =
  'Doğrulama yöntemi (plannedVerificationMethod) T, D, A, C, I anahtarlarından biri ya da birkaçı olmalıdır.';
// Turkce I / İ / ı farki eslesmeyi bozmasin: hepsi "i" sayilir ("i", "I", "Inspection", "İnceleme").
const foldTr = (s) => s.trim().replace(/[İIı]/g, 'i').toLowerCase();
// Tek bir sozcugu anahtara cevirir: anahtar, gosterim kodu (G, M, UB, CoC), test yontemi adi ya da uzun ad.
const METHOD_ALIASES = new Map();
for (const k of PLANNED_METHODS) {
  for (const v of [k, METHOD_CODES[k].tr, METHOD_CODES[k].en, METHOD_LABELS[k].tr, METHOD_LABELS[k].en])
    METHOD_ALIASES.set(foldTr(v), k);
}
for (const [name, k] of Object.entries(METHOD_OF_TEST)) METHOD_ALIASES.set(foldTr(name), k);
// Sartnamelerde sik gecen es anlamlilar (madde ayiklayicinin tanidiklariyla ayni).
for (const [word, k] of [
  ['deney', 'T'],
  ['testing', 'T'],
  ['gösteri', 'D'],
  ['gosterim', 'D'],
  ['demo', 'D'],
  ['inceleme', 'I'],
  ['denetim', 'I'],
  ['gözle muayene', 'I'],
  ['uygunluk beyanı', 'C'],
  ['sertifika', 'C'],
])
  METHOD_ALIASES.set(foldTr(word), k);
function methodKeyOfToken(token) {
  return METHOD_ALIASES.get(foldTr(token)) || null;
}
const canonicalMethods = (keys) => PLANNED_METHODS.filter((k) => keys.includes(k));

/** Saklanan deger -> anahtar dizisi (kanonik sirada; bilinmeyen parca atilir). */
export function plannedMethodKeys(value) {
  if (!value || typeof value !== 'string') return [];
  return canonicalMethods(value.split(','));
}
/** Saklanan deger bu anahtari tasiyor mu? */
export const plannedMethodIncludes = (value, key) => plannedMethodKeys(value).includes(key);
/** Saklanan deger -> okunur metin: "Test, Analiz" (codes: "T – Test, A – Analiz"). */
export function plannedMethodsLabel(value, lang = 'tr', { codes = false } = {}) {
  const l = lang === 'en' ? 'en' : 'tr';
  return plannedMethodKeys(value)
    .map((k) => (codes ? `${METHOD_CODES[k][l]} – ${METHOD_LABELS[k][l]}` : METHOD_LABELS[k][l]))
    .join(', ');
}
/**
 * Istek degerini dogrular ve kanonik saklama bicimine cevirir. Kabul edilenler: anahtar dizisi, virgul /
 * noktali virgul / egik cizgi / + / | ile ayrilmis metin, tek anahtar, gosterim kodu ya da uzun ad
 * (Test / Analiz / Analysis ...). null, '' ve [] = bos (null).
 */
export function normalizePlannedMethod(v) {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  let tokens;
  if (Array.isArray(v)) tokens = v;
  else if (typeof v === 'string') tokens = methodKeyOfToken(v) ? [v] : v.split(/[,;/|+]/);
  else throw bad(METHOD_ERROR, 400, 'INVALID_METHOD');
  const keys = [];
  for (const raw of tokens) {
    if (typeof raw !== 'string') throw bad(METHOD_ERROR, 400, 'INVALID_METHOD');
    if (!raw.trim()) continue;
    const k = methodKeyOfToken(raw);
    if (!k) throw bad(METHOD_ERROR, 400, 'INVALID_METHOD');
    keys.push(k);
  }
  return keys.length ? canonicalMethods(keys).join(',') : null;
}

/**
 * Bir transaction icinde gereksinim olusturur (tek olusturma yoluyla ayni
 * kurallar: toplu kimlik, Parca No, CREATE / PARTNO_ASSIGN audit'i, ust varsa
 * birincil Satisfies bagi hierarchy.js uzerinden). Dogrulama CAGIRANDADIR.
 * @param {object} spec { type, title, description, parent, clearanceLevel, source, componentId,
 *                       attributes, plannedVerificationMethod, author, actor, message, textId }
 * @param {((row: object) => Promise<unknown>) | null} place Aynı işlemde maddeyi belgeye yerleştirir.
 */
export async function createRequirementTx(tx, pid, project, spec, place = null) {
  const textId = spec.textId || (await nextTextIdBatch(tx, pid, spec.type, false, 1))[0];
  let partNo;
  try {
    partNo = await allocatePartNo(tx, pid, spec.parent?.id ?? null, project);
  } catch {
    partNo = null; // Parca No uretilemezse gereksinim yine de olusur (tek olusturmayla ayni).
  }
  const created = await tx.requirement.create({
    data: {
      projectId: pid,
      text_id: textId,
      partNo,
      title: spec.title || '',
      description: spec.description || '',
      type: spec.type,
      field: spec.field || null,
      status: STATUS.IN_REVIEW,
      attributes: spec.attributes || {},
      author: spec.author || null,
      relatedDocuments: [],
      clearanceLevel: spec.clearanceLevel ?? 1,
      componentId: spec.componentId ?? null,
      plannedVerificationMethod: spec.plannedVerificationMethod ?? null,
      ...(spec.source || {}),
      parentId: spec.parent?.id ?? null,
    },
  });
  await audit(tx, pid, {
    action: 'CREATE',
    entityType: 'requirement',
    entityId: created.id,
    textId: created.text_id,
    actor: spec.actor,
    message: spec.message || `Yeni gereksinim: "${labelOf(created)}" (${created.type}).`,
  });
  if (created.partNo)
    await audit(tx, pid, {
      action: 'PARTNO_ASSIGN',
      entityType: 'requirement',
      entityId: created.id,
      textId: created.partNo,
      field: PART_NO_AUDIT_FIELD,
      newValue: created.partNo,
      message: `Parça No atandı: ${created.partNo} (${created.text_id}).`,
      actor: spec.actor,
    });
  // Yerleştirme ve bağ aynı işlemde tamamlanır. İstemci bir alan göndererek
  // denetimi erteleyemez veya atlayamaz.
  if (place) await place(created);
  if (created.parentId) await ensurePrimaryLinkTx(tx, pid, created, { actor: spec.actor, parent: spec.parent });
  return created;
}

/** Kucuk HTML -> duz metin (rapor/Excel hucreleri icin). */
export function plainText(html, max = 0) {
  const s = String(html ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h\d)>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
  return max && s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** Metin -> guvenli paragraf HTML'i (kaynak maddeler icin; sanitize gerektirmez). */
export function textToHtml(text) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return String(text ?? '')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

const TR_ASCII = { İ: 'I', ı: 'i', Ş: 'S', ş: 's', Ğ: 'G', ğ: 'g', Ü: 'U', ü: 'u', Ö: 'O', ö: 'o', Ç: 'C', ç: 'c' };
export function safeFileName(name) {
  // Türkçe harfler önce Latin karşılığına çevrilir ("TİD" → "TID", "Şartname" → "Sartname"); kalan
  // aksanlar NFKD sonrası atılır. Önceden birleşik işaretler alt çizgiye dönüşüyordu ("TI_D").
  const base = String(name || 'export')
    .replace(/[İIıiŞşĞğÜüÖöÇç]/g, (ch) => TR_ASCII[ch] ?? ch)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return base || 'export';
}
