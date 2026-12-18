// ============================================================================
//  versioning.js  —  Issue #57: Gereksinim Degisim Yonetimi (SCD Type 4).
//
//  PUT /requirements/:id sirasinda ALAN BAZLI degisim tespiti yapar. Yalnizca
//  "icerik" alanlari degistiginde RequirementHistory + suspect isaretleme
//  tetiklenir. Status/approvalStatus/locked/updatedAt gibi OTOMATIK cascade
//  alanlari tetiklemez — recomputeStatusesBulk / recomputeApprovalsBulk bu
//  kolonlari updateMany/raw SQL ile DOGRUDAN yazar, PUT handler'ina ugramaz;
//  bu modul yalnizca PUT icerisinde cagrildigi icin otomatik durum gecisleri
//  tablolari cöp bagina cevirmez.
// ============================================================================

import { LINK_TYPE } from './constants.js';
import { propagateSuspect } from './suspectEngine.js';

// PUT'ta degisikligi tetikleyen alan listesi (issue metni: title, description,
// priority, dal_level, field). priority/dal_level artik attributes JSONB
// icinde yasadigi icin ayrica anahtar bazinda karsilastirilir; OZEL (custom)
// attribute degisiklikleri TETIKLEMEZ.
export const CONTENT_TRIGGER_FIELDS = ['title', 'description', 'field'];
export const ATTRIBUTE_TRIGGER_KEYS = ['priority', 'dal_level'];

// Icerik degisimi hangi link tiplerini suspect yapar? (fromId = degisen
// gereksinim: alt gereksinimlere Satisfies + testlere Verifies).
export const SUSPECT_LINK_TYPES = [LINK_TYPE.SATISFIES, LINK_TYPE.VERIFIES];

// Faz 0 (Y-2, ilk adim): degisiklik YUKARI da yayilir — degisen gereksinimin
// ust gereksinim(ler)e Satisfies baglari (toId = degisen) da suspect olur
// (suspectFromTarget). Test TANIMI degisince testi dogrulayan Verifies baglari
// (toId = test) suspect olur. Tek adim; tam gecisli / bag tipi bazli kurallar
// Faz 3'te. isSuspect = kaynak VEYA hedef (tek dogruluk kaynagi).
export const SUSPECT_UP_LINK_TYPES = [LINK_TYPE.SATISFIES];

/**
 * Icerigi degisen kayitlarin baglarini supheli isaretler (ayni transaction).
 * @param {object} tx           Prisma transaction istemcisi
 * @param {string} pid          proje
 * @param {string[]} ids        icerigi degisen kayit kimlikleri
 * @param {'requirement'|'testcase'} kind
 * @returns {Promise<{down:number, up:number}>}
 */
//  1b: bag tipi bazinda politika (LinkType.suspectOnSourceChange /
//  suspectOnTargetChange). Yerlesik tohum yukaridaki sabitleri birebir uretir:
//  Satisfies kaynak+hedef, Verifies kaynak+hedef, Assigned To hicbiri. Tek adim
//  (gecisli motor Faz 3).
//  Faz 3 (IP-3.1): motor suspectEngine.js'tedir. Varsayilan proje ayari
//  ('direct') bugunku tek adimli davranisi BIREBIR uretir; 'transitive' yon
//  tutarli zincirleme yayar. Her isaretleme bir neden satiri (SuspectCause)
//  yazar. ctx: { actor, changeRequestId, cosmetic, fromVersion, toVersion, code }
//  (tek ogeli guncelleme yollari surum degisimini verir).
export async function markSuspectForContentChange(tx, pid, ids, kind = 'requirement', ctx = {}) {
  const list = (Array.isArray(ids) ? ids : [ids]).filter(Boolean);
  if (!list.length) return { down: 0, up: 0 };
  const changes = list.map((id) => ({
    id,
    kind,
    ...(list.length === 1 ? { fromVersion: ctx.fromVersion, toVersion: ctx.toVersion, code: ctx.code ?? null } : {}),
  }));
  return propagateSuspect(tx, pid, changes, kind, ctx);
}

/** Supheli temizlemede yazilacak veri (iki yon birlikte). */
export const SUSPECT_CLEARED = Object.freeze({ isSuspect: false, suspectFromSource: false, suspectFromTarget: false });

/** Bagin supheli yonu: 'source' | 'target' | 'both' | null (eski satir: yon yok -> 'source'). */
export function suspectDirection(link) {
  if (!link?.isSuspect) return null;
  if (link.suspectFromSource && link.suspectFromTarget) return 'both';
  if (link.suspectFromTarget) return 'target';
  return 'source';
}

/**
 * `data`, `before` kaydina gore ICERIK alanlarindan herhangi birini degistiriyor mu?
 * Degistirmeyen alanlar (status, approvalStatus, locked, updatedAt, text_id,
 * relatedDocuments, custom attributes) true dondurmez.
 *
 * @param {object} before  Kayittan onceki hali (Prisma satiri).
 * @param {object} data    PUT'tan gelen, temizlenmis guncel veri (yalnizca
 *                         set edilen alanlar mevcut; `data.attributes`
 *                         validateAndMergeAttributes sonucu TUM attributes).
 * @returns {boolean}
 */
export function contentFieldsChanged(before, data) {
  for (const field of CONTENT_TRIGGER_FIELDS) {
    if (data[field] !== undefined && data[field] !== before[field]) return true;
  }
  const newAttrs = data.attributes || {};
  const oldAttrs = before.attributes || {};
  for (const key of ATTRIBUTE_TRIGGER_KEYS) {
    if (newAttrs[key] !== undefined && newAttrs[key] !== oldAttrs[key]) return true;
  }
  return false;
}

/**
 * Gereksinim icin bir sonraki versiyon numarasini uretir (baz: mevcut max + 1).
 * Cagri, ayni $transaction icinde yapilmalidir ki yarista iki PUT ayni versiyonu
 * uretmesin; @@unique([requirementId, version]) guvenlik agi olarak durur.
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} requirementId
 * @returns {Promise<number>}
 */
export async function nextHistoryVersion(tx, requirementId) {
  const agg = await tx.requirementHistory.aggregate({
    where: { requirementId },
    _max: { version: true },
  });
  return (agg._max.version || 0) + 1;
}
