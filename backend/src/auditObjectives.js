// ============================================================================
//  auditObjectives.js — Adim 13 (denetim paketi): AMAC BAZINDA KANIT TABLOSU.
//  Sozlesme: denetim/yol-haritasi/21-denetim-paketi-api-sozlesmesi.md (bolum 3, 7)
//
//  Amac katalogu PROJE VERISIDIR (AuditObjective + AuditObjectiveCatalog). Satir
//  yoksa profilin yerlesik katalogu (do178c -> DO178C_OBJECTIVES, diger profiller
//  -> bos) salt okunur doner; ilk duzenleme katalogu tohumlar (materialise).
//
//  TELIF: standart metni KOPYALANMAZ. Her amac yalniz tablo / sira kimligi
//  ("A-3" / "1") ve bu aracin KENDI sozcukleriyle yazilmis kisa bir ozetle tutulur;
//  kurum metni duzenleyebilir. Yerlesik seviye uygulanabilirligi bir BASLANGIC
//  noktasidir: kurum, lisansli standart kopyasiyla dogrulamalidir.
//
//  Seviye listesi (AuditObjectiveCatalog.levels) tehlike modulunun
//  hazardSettings.safetyLevels listesinden AYRI tutulur: tehlike seviyeleri istege
//  bagli bir modulun (varsayilan kapali) tehlike siniflandirmasidir ve bos
//  olabilir; yazilim seviyesi ise denetim paketinin hedefidir. Modul aciksa ve
//  liste doluysa yalniz ONERI olarak (suggestedLevels) doner.
//
//  Otomatik denetimler (CHECKS) donmus baseline durumundan, toplu ve bellek ici
//  hesaplanir (N+1 yok); tek canli denetim "acik engelleyici bulgu"dur (tek SQL,
//  gizlilik suzgecli) ve sonucta `basis: 'live'` olarak isaretlenir. Surec
//  amaclarinin cogu aracla OLCULEMEZ: denetimi olmayan amac 'manual'
//  ("elle degerlendirilecek") doner, asla 'satisfied' degil.
//
//  Elle degerlendirme: AuditObjectiveAssessment (append-only, DB tetikleyicisi),
//  denetim satiriyla ayni transaction'da.
// ============================================================================
import { Prisma } from '@prisma/client';
import express from 'express';
import {
  prisma,
  bad,
  wrap,
  projectTx,
  actorOf,
  audit,
  auditValue,
  assertPerm,
  hasPerm,
  isProjectLead,
  authorNameOf,
} from './chainCommon.js';
import { currentClearance } from './access.js';
import { effectiveHazardSettings } from './hazards.js';

// ---------------------------------------------------------------------------
//  Sabitler
// ---------------------------------------------------------------------------
export const CHECK_KINDS = {
  upward_trace: {
    label: 'Yukarı izlenebilirlik kapsamı',
    hint: 'Kullanıcı seviyesi dışındaki her gereksinimin ağaç bağlantısıyla bir üst gereksinimi var.',
  },
  downward_trace: {
    label: 'Aşağı izlenebilirlik',
    hint: 'Kullanıcı ve sistem seviyesindeki her gereksinimin en az bir alt gereksinimi var.',
  },
  test_coverage: {
    label: 'Test kapsamı (geçerli koşum)',
    hint: 'Her gereksinimi doğrulayan en az bir test baseline anında geçerli bir koşumla "Geçti".',
  },
  approval: { label: 'Onay durumu', hint: 'Baseline anında onaylı gereksinim ve test oranı.' },
  review_coverage: {
    label: 'Kapanmış gözden geçirme kapsamı',
    hint: 'Baseline’ın yakaladığı kapanmış gözden geçirme kayıtlarının kapsadığı öğe oranı.',
  },
  open_blocking_findings: {
    label: 'Açık engelleyici / önemli bulgu',
    hint: 'Paket anında açık engelleyici ya da önemli gözden geçirme bulgusu yok (canlı).',
  },
  open_suspects: { label: 'Açık şüpheli bağlantı', hint: 'Baseline anında şüpheli işaretli bağlantı yok.' },
  open_tbd: { label: 'Açık TBD', hint: 'Baseline’daki metinlerde belirlenmemiş (TBD) ifade yok.' },
  signatures_complete: {
    label: 'İmzaların tamlığı',
    hint: 'Pakete giren her baseline’ın imza durumu “imzalandı”.',
  },
};
export const CHECK_KEYS = Object.keys(CHECK_KINDS);

/** Paket dosya grupları (kanıt kuralı bu anahtarlara atıf yapar). */
export const EVIDENCE_KINDS = {
  documents: 'Belgeler (Word / HTML)',
  traceability: 'İzlenebilirlik matrisi',
  verification: 'Doğrulama matrisi',
  compliance: 'Uyum matrisi',
  reviews: 'Gözden geçirme kayıtları',
  testRuns: 'Test koşum listesi',
  attachments: 'Test kanıtı ekleri',
  defects: 'Açık kusurlar',
  redline: 'Kırmızı çizgili fark',
  changeRequests: 'Değişiklik talepleri',
  quality: 'Yazım kalitesi ve TBD listesi',
  hazards: 'Tehlike kütüğü',
  auditTrail: 'Denetim izi özeti',
  objectives: 'Amaç bazında kanıt tablosu',
};
export const EVIDENCE_KEYS = Object.keys(EVIDENCE_KINDS);

export const RESULT_STATUSES = ['satisfied', 'partial', 'missing', 'not_applicable', 'manual'];
export const RESULT_LABELS = {
  satisfied: 'Karşılandı',
  partial: 'Kısmen',
  missing: 'Eksik',
  not_applicable: 'Uygulanamaz',
  manual: 'Elle değerlendirilecek',
};
export const ASSESSMENT_STATUSES = ['satisfied', 'partial', 'not_satisfied', 'not_applicable'];
export const ASSESSMENT_LABELS = {
  satisfied: 'Karşılandı',
  partial: 'Kısmen',
  not_satisfied: 'Karşılanmadı',
  not_applicable: 'Uygulanamaz',
};
export const LIMITS = Object.freeze({ objectives: 300, levels: 20, summary: 600, note: 4000, missingList: 200 });
const KEY_RE = /^[a-z0-9][a-z0-9_.-]{0,39}$/;

// ---------------------------------------------------------------------------
//  Yerlesik DO-178C katalogu (kendi sozcuklerimizle; standart metni YOK)
// ---------------------------------------------------------------------------
const ABCD = ['A', 'B', 'C', 'D'];
const ABC = ['A', 'B', 'C'];
const AB = ['A', 'B'];
const A = ['A'];
const o = (tableRef, rowRef, summary, levels, checks = [], evidence = []) => ({
  key: `${tableRef.replace('-', '').toLowerCase()}-${rowRef}`,
  tableRef,
  rowRef: String(rowRef),
  summary,
  levels,
  checks,
  evidence,
});
export const DO178C_LEVELS = ['A', 'B', 'C', 'D'];
export const DO178C_OBJECTIVES = Object.freeze(
  [
    o('A-1', 1, 'Yazılım yaşam döngüsü süreçleri ve aralarındaki ilişki tanımlı.', ABCD),
    o('A-1', 2, 'Süreçler arası geçiş ölçütleri belirlenmiş.', ABC),
    o('A-1', 3, 'Kullanılacak yaşam döngüsü ortamı (araçlar dahil) seçilmiş ve tanımlı.', ABC),
    o('A-1', 4, 'Ek hususlar (ör. araç kullanımı, önceden geliştirilmiş yazılım) planlarda ele alınmış.', ABCD),
    o('A-1', 5, 'Gereksinim, tasarım ve kod standartları tanımlı.', ABC),
    o('A-1', 6, 'Yazılım planları standarda uygun hazırlanmış.', ABC),
    o('A-1', 7, 'Planların hazırlanması ve güncellenmesi eşgüdümlü yürütülüyor.', ABC),
    o('A-2', 1, 'Üst seviye gereksinimler geliştirilmiş.', ABCD, ['approval'], ['documents']),
    o('A-2', 2, 'Türetilmiş üst seviye gereksinimler tanımlanmış ve sistem süreçlerine bildirilmiş.', ABCD),
    o('A-2', 3, 'Yazılım mimarisi geliştirilmiş.', ABC),
    o('A-2', 4, 'Alt seviye gereksinimler geliştirilmiş.', ABC, ['approval'], ['documents']),
    o('A-2', 5, 'Türetilmiş alt seviye gereksinimler tanımlanmış ve bildirilmiş.', ABC),
    o('A-2', 6, 'Kaynak kod geliştirilmiş.', ABC),
    o('A-2', 7, 'Çalıştırılabilir kod ve parametre veri dosyaları üretilip hedefe yüklenmiş.', ABCD),
    o(
      'A-3',
      1,
      'Üst seviye gereksinimler sistem gereksinimleriyle uyumlu.',
      ABCD,
      ['upward_trace', 'review_coverage'],
      ['traceability', 'reviews'],
    ),
    o(
      'A-3',
      2,
      'Üst seviye gereksinimler doğru ve tutarlı.',
      ABCD,
      ['review_coverage', 'open_blocking_findings', 'open_tbd'],
      ['reviews', 'quality'],
    ),
    o('A-3', 3, 'Üst seviye gereksinimler hedef bilgisayarla uyumlu.', ABC),
    o('A-3', 4, 'Üst seviye gereksinimler doğrulanabilir.', ABC, ['open_tbd'], ['quality', 'verification']),
    o('A-3', 5, 'Üst seviye gereksinimler gereksinim standartlarına uygun.', ABC, [], ['quality']),
    o(
      'A-3',
      6,
      'Üst seviye gereksinimler sistem gereksinimlerine izlenebilir.',
      ABCD,
      ['upward_trace'],
      ['traceability'],
    ),
    o('A-3', 7, 'Algoritmalar doğru.', ABC),
    o(
      'A-4',
      1,
      'Alt seviye gereksinimler üst seviye gereksinimlerle uyumlu.',
      ABC,
      ['upward_trace', 'review_coverage'],
      ['traceability', 'reviews'],
    ),
    o(
      'A-4',
      2,
      'Alt seviye gereksinimler doğru ve tutarlı.',
      ABC,
      ['review_coverage', 'open_tbd'],
      ['reviews', 'quality'],
    ),
    o('A-4', 3, 'Alt seviye gereksinimler hedef bilgisayarla uyumlu.', AB),
    o('A-4', 4, 'Alt seviye gereksinimler doğrulanabilir.', AB, ['open_tbd'], ['quality']),
    o('A-4', 5, 'Alt seviye gereksinimler tasarım standartlarına uygun.', ABC),
    o(
      'A-4',
      6,
      'Alt seviye gereksinimler üst seviye gereksinimlere izlenebilir.',
      ABC,
      ['upward_trace'],
      ['traceability'],
    ),
    o('A-4', 7, 'Algoritmalar doğru.', ABC),
    o('A-4', 8, 'Mimari üst seviye gereksinimlerle uyumlu.', ABC),
    o('A-4', 9, 'Mimari tutarlı.', ABC),
    o('A-4', 10, 'Mimari hedef bilgisayarla uyumlu.', AB),
    o('A-4', 11, 'Mimari doğrulanabilir.', AB),
    o('A-4', 12, 'Mimari tasarım standartlarına uygun.', ABC),
    o('A-4', 13, 'Bölümleme (partitioning) bütünlüğü doğrulanmış.', ABCD),
    o('A-5', 1, 'Kaynak kod alt seviye gereksinimlerle uyumlu.', ABC),
    o('A-5', 2, 'Kaynak kod mimariyle uyumlu.', ABC),
    o('A-5', 3, 'Kaynak kod doğrulanabilir.', AB),
    o('A-5', 4, 'Kaynak kod kodlama standartlarına uygun.', ABC),
    o('A-5', 5, 'Kaynak kod alt seviye gereksinimlere izlenebilir.', ABC),
    o('A-5', 6, 'Kaynak kod doğru ve tutarlı.', ABC),
    o('A-5', 7, 'Bütünleştirme sürecinin çıktısı eksiksiz ve doğru.', ABC),
    o('A-5', 8, 'Parametre veri dosyası doğru ve eksiksiz.', ABCD),
    o('A-5', 9, 'Parametre veri dosyasının doğrulaması tamamlanmış.', ABCD),
    o(
      'A-6',
      1,
      'Çalıştırılabilir kod üst seviye gereksinimleri karşılıyor.',
      ABCD,
      ['test_coverage'],
      ['verification', 'testRuns'],
    ),
    o('A-6', 2, 'Çalıştırılabilir kod üst seviye gereksinimlere göre dayanıklı.', ABCD, [], ['testRuns']),
    o(
      'A-6',
      3,
      'Çalıştırılabilir kod alt seviye gereksinimleri karşılıyor.',
      ABC,
      ['test_coverage'],
      ['verification', 'testRuns'],
    ),
    o('A-6', 4, 'Çalıştırılabilir kod alt seviye gereksinimlere göre dayanıklı.', ABC, [], ['testRuns']),
    o('A-6', 5, 'Çalıştırılabilir kod hedef bilgisayarla uyumlu.', ABCD),
    o('A-7', 1, 'Test prosedürleri doğru.', ABC, ['review_coverage'], ['reviews']),
    o(
      'A-7',
      2,
      'Test sonuçları doğru; farklılıklar açıklanmış.',
      ABC,
      ['test_coverage', 'open_blocking_findings'],
      ['testRuns', 'defects'],
    ),
    o(
      'A-7',
      3,
      'Üst seviye gereksinimlerin test kapsamı sağlanmış.',
      ABCD,
      ['test_coverage'],
      ['verification', 'testRuns'],
    ),
    o(
      'A-7',
      4,
      'Alt seviye gereksinimlerin test kapsamı sağlanmış.',
      ABC,
      ['test_coverage'],
      ['verification', 'testRuns'],
    ),
    o('A-7', 5, 'Yapısal kapsam: değiştirilmiş koşul / karar (MC/DC) sağlanmış.', A),
    o('A-7', 6, 'Yapısal kapsam: karar kapsamı sağlanmış.', AB),
    o('A-7', 7, 'Yapısal kapsam: komut kapsamı sağlanmış.', ABC),
    o('A-7', 8, 'Veri ve kontrol bağlaşımı kapsamı sağlanmış.', ABC),
    o('A-7', 9, 'Kaynak koda izlenemeyen ek kodun doğrulaması yapılmış.', A),
    o('A-8', 1, 'Yapılandırma öğeleri tanımlanmış.', ABCD, ['signatures_complete'], ['documents']),
    o(
      'A-8',
      2,
      'Baseline’lar ve izlenebilirlik kurulmuş.',
      ABCD,
      ['upward_trace', 'downward_trace', 'signatures_complete'],
      ['traceability', 'documents'],
    ),
    o(
      'A-8',
      3,
      'Problem raporlama, değişiklik kontrolü, değişiklik gözden geçirmesi ve durum izleme kurulmuş.',
      ABCD,
      ['open_suspects'],
      ['changeRequests', 'redline', 'defects'],
    ),
    o('A-8', 4, 'Arşivleme, geri alma ve yayın süreçleri kurulmuş.', ABCD),
    o('A-8', 5, 'Yazılım yükleme kontrolü kurulmuş.', ABCD),
    o('A-8', 6, 'Yaşam döngüsü ortamı kontrol altında.', ABCD),
    o('A-9', 1, 'Planlar ve standartlar geliştirilmiş ve uygunluk açısından gözden geçirilmiş.', ABC),
    o('A-9', 2, 'Yaşam döngüsü süreçleri planlara ve standartlara uygun yürütülüyor.', ABCD, [], ['auditTrail']),
    o('A-9', 3, 'Geçiş ölçütleri karşılanmış.', AB),
    o('A-9', 4, 'Yazılım uygunluk gözden geçirmesi yapılmış.', ABCD),
    o('A-9', 5, 'Kalite güvence kayıtları tutuluyor.', ABCD, [], ['auditTrail']),
    o('A-10', 1, 'Sertifikasyon makamıyla iletişim ve karşılıklı anlayış sağlanmış.', ABCD),
    o('A-10', 2, 'Uygunluk yöntemleri önerilmiş ve üzerinde anlaşılmış.', ABCD),
    o('A-10', 3, 'Uygunluk kanıtları sunulmuş.', ABCD, [], ['objectives']),
  ].map((x, i) => Object.freeze({ ...x, sortIndex: (i + 1) * 10 })),
);

export function profileCatalog(profile) {
  if (profile === 'do178c') return { source: 'do178c', levels: [...DO178C_LEVELS], objectives: DO178C_OBJECTIVES };
  return { source: 'empty', levels: [], objectives: [] };
}

// ---------------------------------------------------------------------------
//  Dogrulama
// ---------------------------------------------------------------------------
const strList = (v, label, { max = 20, re = null, allowed = null } = {}) => {
  if (v === undefined) return undefined;
  if (!Array.isArray(v)) throw bad(`${label} dizi olmalı.`, 400, 'INVALID_OBJECTIVE');
  if (v.length > max) throw bad(`${label} en fazla ${max} eleman olabilir.`, 400, 'INVALID_OBJECTIVE');
  const out = [];
  for (const x of v) {
    const s = typeof x === 'string' ? x.trim() : '';
    if (!s || (re && !re.test(s)) || (allowed && !allowed.includes(s)))
      throw bad(`${label}: geçersiz değer "${String(x).slice(0, 40)}".`, 400, 'INVALID_OBJECTIVE');
    if (!out.includes(s)) out.push(s);
  }
  return out;
};
const LEVEL_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,19}$/;

export function normalizeLevels(v) {
  const out = strList(v, 'levels', { max: LIMITS.levels, re: LEVEL_RE });
  if (out === undefined) throw bad('levels zorunlu.', 400, 'INVALID_OBJECTIVE');
  return out;
}

/** Amac girdisi (olusturma: tam; guncelleme: kismi). */
export function normalizeObjective(body, { partial = false } = {}) {
  const b = body && typeof body === 'object' ? body : {};
  const out = {};
  if (!partial || b.key !== undefined) {
    if (typeof b.key !== 'string' || !KEY_RE.test(b.key))
      throw bad('key küçük harf / rakam ile başlamalı (en fazla 40; a-z 0-9 _ . -).', 400, 'INVALID_OBJECTIVE');
    out.key = b.key;
  }
  if (!partial || b.tableRef !== undefined) {
    const t = typeof b.tableRef === 'string' ? b.tableRef.trim() : '';
    if (!t || t.length > 20) throw bad('tableRef zorunlu (en fazla 20 karakter).', 400, 'INVALID_OBJECTIVE');
    out.tableRef = t;
  }
  if (b.rowRef !== undefined) {
    const r = b.rowRef === null ? '' : String(b.rowRef).trim();
    if (r.length > 20) throw bad('rowRef en fazla 20 karakter olabilir.', 400, 'INVALID_OBJECTIVE');
    out.rowRef = r;
  }
  if (!partial || b.summary !== undefined) {
    const s = typeof b.summary === 'string' ? b.summary.trim() : '';
    if (!s || s.length > LIMITS.summary)
      throw bad(`summary zorunlu (en fazla ${LIMITS.summary} karakter).`, 400, 'INVALID_OBJECTIVE');
    out.summary = s;
  }
  const levels = strList(b.levels, 'levels', { max: LIMITS.levels, re: LEVEL_RE });
  if (levels !== undefined) out.levels = levels;
  const checks = strList(b.checks, 'checks', { max: CHECK_KEYS.length, allowed: CHECK_KEYS });
  if (checks !== undefined) out.checks = checks;
  const evidence = strList(b.evidence, 'evidence', { max: EVIDENCE_KEYS.length, allowed: EVIDENCE_KEYS });
  if (evidence !== undefined) out.evidence = evidence;
  if (b.sortIndex !== undefined) {
    if (!Number.isInteger(b.sortIndex) || b.sortIndex < 0 || b.sortIndex > 1e6)
      throw bad('sortIndex 0..1000000 tam sayı olmalı.', 400, 'INVALID_OBJECTIVE');
    out.sortIndex = b.sortIndex;
  }
  if (b.isActive !== undefined) {
    if (typeof b.isActive !== 'boolean') throw bad('isActive mantıksal olmalı.', 400, 'INVALID_OBJECTIVE');
    out.isActive = b.isActive;
  }
  return out;
}

function reasonFrom(body) {
  const r = typeof body?.reason === 'string' ? body.reason.trim() : '';
  if (r.length < 3) throw bad('Gerekçe zorunlu (en az 3 karakter).', 400, 'REASON_REQUIRED');
  return r.slice(0, 1000);
}

async function assertCatalogEditor(req) {
  if (isProjectLead(req)) return;
  if (await hasPerm(req, 'manage_data_model')) return;
  throw bad(
    'Bu işlem yalnız Proje Yürütücüsü ya da veri modeli yöneticisi tarafından yapılabilir.',
    403,
    'PERMISSION_DENIED',
  );
}
export { assertCatalogEditor };

// ---------------------------------------------------------------------------
//  Okuma
// ---------------------------------------------------------------------------
const view = (x) => ({
  key: x.key,
  tableRef: x.tableRef,
  rowRef: x.rowRef ?? '',
  summary: x.summary,
  levels: [...(x.levels || [])],
  checks: [...(x.checks || [])],
  evidence: [...(x.evidence || [])],
  sortIndex: x.sortIndex ?? 0,
  isActive: x.isActive !== false,
});

/** Etkin katalog: { materialized, source, levels, objectives[] }. */
export async function loadCatalog(db, pid) {
  const [project, cat] = await Promise.all([
    db.project.findUnique({ where: { id: pid }, select: { profile: true } }),
    db.auditObjectiveCatalog.findUnique({ where: { projectId: pid } }),
  ]);
  if (!cat) {
    const p = profileCatalog(project?.profile);
    return {
      materialized: false,
      profile: project?.profile ?? null,
      source: p.source,
      version: 0,
      levels: p.levels,
      objectives: p.objectives.map(view),
    };
  }
  const rows = await db.auditObjective.findMany({
    where: { projectId: pid },
    orderBy: [{ sortIndex: 'asc' }, { key: 'asc' }],
  });
  return {
    materialized: true,
    profile: project?.profile ?? null,
    source: cat.source,
    version: cat.version,
    levels: Array.isArray(cat.levels) ? cat.levels : [],
    objectives: rows.map(view),
  };
}

/**
 * Pakete bagli degerlendirme, paketin ANLIK etiketi okuyucuyu astiginda gorunmez (T2-E, belge 25 aday 7):
 * satirin kendi etiketi eski olabilir (etiket 1'de yazilmis ya da paketin etiketi sonradan yukselmis).
 * Paket satiri yoksa (silinmis) kural uygulanmaz.
 */
const packageGateSql = (level) => Prisma.sql`NOT EXISTS (
  SELECT 1 FROM "AuditPackage" ap WHERE ap.id = a."packageId" AND ap."clearanceLevel" > ${level}::int)`;

/** Her amac icin en son (gorulebilir) elle degerlendirme. */
export async function latestAssessments(db, pid, keys = null) {
  const level = currentClearance() ?? 5;
  const rows = await db.$queryRaw`
    SELECT DISTINCT ON ("objectiveKey") id, "objectiveKey", "packageId", status, note, "fileId",
           "clearanceLevel", "assessedBy", "assessedByName", "createdAt"
      FROM "AuditObjectiveAssessment" a
     WHERE "projectId" = ${pid} AND "clearanceLevel" <= ${level}
       AND ${packageGateSql(level)}
     ORDER BY "objectiveKey", "createdAt" DESC, id DESC`;
  const out = new Map();
  for (const r of rows) if (!keys || keys.includes(r.objectiveKey)) out.set(r.objectiveKey, r);
  return out;
}

async function suggestedLevels(db, pid) {
  const p = await db.project.findUnique({
    where: { id: pid },
    select: { hazardsEnabled: true, hazardSettings: true, profile: true },
  });
  if (!p?.hazardsEnabled) return [];
  try {
    return (effectiveHazardSettings(p.hazardSettings, p.profile).safetyLevels || []).map((x) => x.key);
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
//  Yazma (tohumlama + duzenleme), proje kilidi altinda, denetimli
// ---------------------------------------------------------------------------
async function materializeTx(tx, pid, req, { replace = false } = {}) {
  const existing = await tx.auditObjectiveCatalog.findUnique({ where: { projectId: pid } });
  if (existing && !replace) return existing;
  const project = await tx.project.findUnique({ where: { id: pid }, select: { profile: true } });
  const p = profileCatalog(project?.profile);
  if (existing) await tx.auditObjective.deleteMany({ where: { projectId: pid } });
  if (p.objectives.length)
    await tx.auditObjective.createMany({
      data: p.objectives.map((x) => ({
        projectId: pid,
        key: x.key,
        tableRef: x.tableRef,
        rowRef: x.rowRef,
        summary: x.summary,
        levels: [...x.levels],
        checks: [...x.checks],
        evidence: [...x.evidence],
        sortIndex: x.sortIndex,
      })),
    });
  const cat = existing
    ? await tx.auditObjectiveCatalog.update({
        where: { projectId: pid },
        data: { levels: p.levels, source: p.source, version: { increment: 1 }, updatedBy: actorOf(req) },
      })
    : await tx.auditObjectiveCatalog.create({
        data: { projectId: pid, levels: p.levels, source: p.source, version: 1, updatedBy: actorOf(req) },
      });
  return cat;
}

async function bumpTx(tx, pid, req, data = {}) {
  return tx.auditObjectiveCatalog.update({
    where: { projectId: pid },
    data: { ...data, source: 'custom', version: { increment: 1 }, updatedBy: actorOf(req) },
  });
}

/** Elle degerlendirme yazar (append-only satir + denetim, tek transaction). */
export async function writeAssessment(req, pid, key, body, { packageId = null, packageLevel = 1 } = {}) {
  await assertCatalogEditor(req);
  const b = body && typeof body === 'object' ? body : {};
  const catalog = await loadCatalog(prisma, pid);
  const obj = catalog.objectives.find((x) => x.key === key);
  if (!obj) throw bad('Amaç bulunamadı.', 404, 'OBJECTIVE_NOT_FOUND');
  if (!ASSESSMENT_STATUSES.includes(b.status))
    throw bad(`status ${ASSESSMENT_STATUSES.join(' | ')} olmalı.`, 400, 'INVALID_ASSESSMENT');
  const note = typeof b.note === 'string' ? b.note.trim() : '';
  if (note.length > LIMITS.note)
    throw bad(`note en fazla ${LIMITS.note} karakter olabilir.`, 400, 'INVALID_ASSESSMENT');
  if (note.length < 3) throw bad('Gerekçe notu zorunlu (en az 3 karakter).', 400, 'REASON_REQUIRED');
  const level = currentClearance() ?? 1;
  // Belge 25, bulgu 7: pakete bagli degerlendirme paketin etiketinin altinda olamaz.
  let label = Math.max(1, packageLevel || 1);
  if (b.clearanceLevel !== undefined) {
    if (!Number.isInteger(b.clearanceLevel) || b.clearanceLevel < 1 || b.clearanceLevel > 5)
      throw bad('clearanceLevel 1-5 arasında olmalı.', 400, 'INVALID_CLEARANCE');
    if (b.clearanceLevel > level)
      throw bad('Etiket bu işlem için izin verilen gizlilik sınırını aşıyor.', 403, 'INVALID_CLEARANCE');
    label = Math.max(label, b.clearanceLevel);
  }
  let fileId = null;
  if (b.fileId !== undefined && b.fileId !== null && b.fileId !== '') {
    const f = await prisma.projectDocument.findFirst({
      where: { id: String(b.fileId), projectId: pid },
      select: { id: true, clearanceLevel: true },
    });
    if (!f) throw bad('Kütüphane dosyası bulunamadı.', 404, 'FILE_NOT_FOUND');
    fileId = f.id;
    label = Math.max(label, f.clearanceLevel || 1);
  }
  const name = await authorNameOf(req);
  return projectTx(pid, async (tx) => {
    const row = await tx.auditObjectiveAssessment.create({
      data: {
        projectId: pid,
        objectiveKey: key,
        packageId,
        status: b.status,
        note,
        fileId,
        clearanceLevel: label,
        assessedBy: actorOf(req),
        assessedByName: name,
      },
    });
    await audit(tx, pid, {
      action: 'AUDIT_OBJECTIVE_ASSESS',
      entityType: 'auditObjective',
      entityId: key,
      textId: `${obj.tableRef}${obj.rowRef ? ` / ${obj.rowRef}` : ''}`,
      actor: actorOf(req),
      field: 'status',
      newValue: auditValue({ status: b.status, packageId, fileId }),
      reason: note.slice(0, 1000),
      message: `Amaç elle değerlendirildi: ${obj.tableRef} / ${obj.rowRef} → ${ASSESSMENT_LABELS[b.status]}.`,
    });
    return row;
  });
}

export const assessmentView = (r) =>
  r
    ? {
        id: r.id,
        objectiveKey: r.objectiveKey,
        packageId: r.packageId ?? null,
        status: r.status,
        statusLabel: ASSESSMENT_LABELS[r.status] || r.status,
        note: r.note,
        fileId: r.fileId ?? null,
        clearanceLevel: r.clearanceLevel,
        assessedBy: r.assessedBy,
        assessedByName: r.assessedByName,
        createdAt: r.createdAt,
      }
    : null;

// ---------------------------------------------------------------------------
//  Otomatik denetimler (donmus durumdan; saf + tek canli SQL)
// ---------------------------------------------------------------------------
const ref = (x) => ({
  id: x.id,
  code: x.data?.text_id ?? null,
  title: x.data?.title ?? '',
  entityType: x.entityType,
});
function ratioResult(kind, total, missing, extra = {}) {
  if (!total)
    return {
      kind,
      label: CHECK_KINDS[kind].label,
      status: 'not_applicable',
      total: 0,
      ok: 0,
      ratio: null,
      missing: [],
      ...extra,
    };
  const ok = total - missing.length;
  return {
    kind,
    label: CHECK_KINDS[kind].label,
    status: !missing.length ? 'satisfied' : ok === 0 ? 'missing' : 'partial',
    total,
    ok,
    ratio: Math.round((ok / total) * 1000) / 1000,
    missingCount: missing.length,
    missing: missing.slice(0, LIMITS.missingList),
    ...extra,
  };
}
function countResult(kind, offenders, extra = {}) {
  return {
    kind,
    label: CHECK_KINDS[kind].label,
    status: offenders.length ? 'missing' : 'satisfied',
    total: offenders.length,
    ok: offenders.length ? 0 : 1,
    ratio: null,
    missingCount: offenders.length,
    missing: offenders.slice(0, LIMITS.missingList),
    ...extra,
  };
}

/**
 * Tum denetimleri bir kez hesaplar.
 * @param {object} input { model, items: Map(id -> {entityType,id,data}), links: [{fromId,toId,type,isSuspect,...}],
 *   reviewCoverage: Set(itemId) (baseline surumu gozden gecirilmis ogeler), tbdItems: Map(itemId -> count),
 *   openFindings: [{entityId,...}], hiddenFindings: number (gorulemeyen acik bulgu sayisi),
 *   signatures: [{ baselineId, name, status }], baselineAt, liveAt }
 */
export function computeChecks(input) {
  const { model, items, links } = input;
  // Generic items carry no hierarchy level. Use the captured document placement,
  // including for packages containing no live version of the requirement.
  const levelOf = (r) => {
    const role = input.placement?.get(r.id)?.role;
    if (role === 'customer') return 'user';
    if (role === 'system' || role === 'subsystem') return role;
    return model?.levelOf(r.data?.type) ?? null;
  };
  const reqs = [...items.values()].filter((x) => x.entityType === 'requirement');
  const all = [...items.values()];
  const tree = model?.treeLinkType;
  const verif = new Set(model?.verificationLinkTypes || []);
  const hasParent = new Set();
  const hasChild = new Set();
  const verifiers = new Map();
  for (const l of links) {
    if (l.type === tree) {
      hasParent.add(l.toId);
      hasChild.add(l.fromId);
    } else if (verif.has(l.type)) {
      if (!verifiers.has(l.fromId)) verifiers.set(l.fromId, []);
      verifiers.get(l.fromId).push(l.toId);
    }
  }
  const basis = { basis: 'baseline', at: input.baselineAt ?? null };
  const out = {};
  // Yukari: müşteri dokümanları dışındaki gereksinimler
  const upCand = reqs.filter((r) => levelOf(r) !== 'user');
  out.upward_trace = ratioResult(
    'upward_trace',
    upCand.length,
    upCand.filter((r) => !hasParent.has(r.id)).map(ref),
    basis,
  );
  const downCand = reqs.filter((r) => ['user', 'system'].includes(levelOf(r)));
  out.downward_trace = ratioResult(
    'downward_trace',
    downCand.length,
    downCand.filter((r) => !hasChild.has(r.id)).map(ref),
    basis,
  );
  const covCand = reqs;
  const passed = (id) => {
    const t = items.get(id);
    return t && t.entityType === 'testcase' && t.data?.verificationStatus === 'Passed';
  };
  out.test_coverage = ratioResult(
    'test_coverage',
    covCand.length,
    covCand.filter((r) => !(verifiers.get(r.id) || []).some(passed)).map(ref),
    basis,
  );
  out.approval = ratioResult(
    'approval',
    all.length,
    all.filter((x) => x.data?.approvalStatus !== 'Approved').map(ref),
    basis,
  );
  out.review_coverage = ratioResult(
    'review_coverage',
    all.length,
    all.filter((x) => !input.reviewCoverage?.has(x.id)).map(ref),
    basis,
  );
  // Gorulemeyen acik bulgular yalniz sayi olarak gelir (hiddenFindings); varsa denetim
  // "karsilandi" sayilmaz ve sayi sonuca yazilir (icerik yok).
  const hiddenFindings = Number(input.hiddenFindings) || 0;
  out.open_blocking_findings = countResult(
    'open_blocking_findings',
    [
      ...(input.openFindings || []).map((f) => ({
        id: f.entityId,
        code: items.get(f.entityId)?.data?.text_id ?? null,
        title: items.get(f.entityId)?.data?.title ?? '',
        entityType: f.entityType,
        finding: `${f.severity} #${f.seq}`,
      })),
      ...Array.from({ length: Math.min(hiddenFindings, LIMITS.missingList) }, () => ({ redacted: true })),
    ],
    { basis: 'live', at: input.liveAt ?? null, hidden: hiddenFindings },
  );
  if (hiddenFindings > LIMITS.missingList) {
    out.open_blocking_findings.total += hiddenFindings - LIMITS.missingList;
    out.open_blocking_findings.missingCount += hiddenFindings - LIMITS.missingList;
  }
  out.open_suspects = countResult(
    'open_suspects',
    links
      .filter((l) => l.isSuspect)
      .map((l) => ({
        id: l.id,
        code: `${l.fromTextId || l.fromId} → ${l.toTextId || l.toId}`,
        title: l.type,
        entityType: 'link',
      })),
    basis,
  );
  out.open_tbd = countResult(
    'open_tbd',
    [...(input.tbdItems || new Map()).entries()]
      .filter(([, n]) => n > 0)
      .map(([id, n]) => ({ ...ref(items.get(id) || { id, data: {} }), count: n })),
    basis,
  );
  const sigs = input.signatures || [];
  out.signatures_complete = sigs.length
    ? countResult(
        'signatures_complete',
        sigs
          .filter((s) => s.status !== 'signed')
          .map((s) => ({
            id: s.baselineId,
            code: s.versionLabel || null,
            title: s.name,
            entityType: 'baseline',
            status: s.status,
          })),
        basis,
      )
    : {
        kind: 'signatures_complete',
        label: CHECK_KINDS.signatures_complete.label,
        status: 'not_applicable',
        total: 0,
        ok: 0,
        ratio: null,
        missing: [],
      };
  return out;
}

/** Amac sonucu = denetimlerinin birlesimi; denetimsiz amac 'manual'. */
export function objectiveResult(obj, checks, { level = null, assessment = null, evidencePaths = {} } = {}) {
  const applies = !level || !obj.levels.length || obj.levels.includes(level);
  const evidence = obj.evidence.map((k) => ({ key: k, label: EVIDENCE_KINDS[k] || k, files: evidencePaths[k] || [] }));
  const manual = assessmentView(assessment);
  let status;
  let ratio = null;
  let used = [];
  if (!applies) status = 'not_applicable';
  else if (!obj.checks.length) status = 'manual';
  else {
    used = obj.checks.map((k) => checks[k]).filter(Boolean);
    const relevant = used.filter((c) => c.status !== 'not_applicable');
    if (!relevant.length) status = 'not_applicable';
    else if (relevant.every((c) => c.status === 'satisfied')) status = 'satisfied';
    else if (relevant.every((c) => c.status === 'missing')) status = 'missing';
    else status = 'partial';
    const ratios = relevant.filter((c) => c.ratio !== null);
    if (ratios.length) {
      const tot = ratios.reduce((s, c) => s + c.total, 0);
      const ok = ratios.reduce((s, c) => s + c.ok, 0);
      ratio = tot ? Math.round((ok / tot) * 1000) / 1000 : null;
    }
  }
  let effectiveStatus = status;
  if (applies && manual) {
    if (manual.status === 'not_applicable') effectiveStatus = 'not_applicable';
    else if (status === 'manual')
      effectiveStatus =
        manual.status === 'not_satisfied' ? 'missing' : manual.status === 'partial' ? 'partial' : 'satisfied';
  }
  const missing = [];
  for (const c of used)
    for (const m of c.missing || []) if (missing.length < LIMITS.missingList) missing.push({ check: c.kind, ...m });
  return {
    key: obj.key,
    tableRef: obj.tableRef,
    rowRef: obj.rowRef,
    summary: obj.summary,
    levels: obj.levels,
    applies,
    status,
    statusLabel: RESULT_LABELS[status],
    effectiveStatus,
    effectiveStatusLabel: RESULT_LABELS[effectiveStatus],
    ratio,
    checks: used.map((c) => ({
      kind: c.kind,
      label: c.label,
      status: c.status,
      ratio: c.ratio,
      total: c.total,
      ok: c.ok,
      missingCount: c.missingCount ?? 0,
      basis: c.basis ?? 'baseline',
      at: c.at ?? null,
    })),
    missing,
    evidence,
    assessment: manual,
  };
}

export function summarizeObjectives(rows) {
  const counts = Object.fromEntries(RESULT_STATUSES.map((s) => [s, 0]));
  for (const r of rows) counts[r.effectiveStatus] = (counts[r.effectiveStatus] || 0) + 1;
  return { total: rows.length, byStatus: counts };
}

// ---------------------------------------------------------------------------
//  Uclar
// ---------------------------------------------------------------------------
export function auditObjectiveRouter() {
  const r = express.Router({ mergeParams: true });

  r.get(
    '/audit-objectives',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      await assertPerm(req, 'read');
      const catalog = await loadCatalog(prisma, pid);
      const latest = await latestAssessments(prisma, pid);
      res.set('Cache-Control', 'no-store').json({
        ...catalog,
        suggestedLevels: await suggestedLevels(prisma, pid),
        checkKinds: CHECK_KEYS.map((k) => ({ key: k, ...CHECK_KINDS[k] })),
        evidenceKinds: EVIDENCE_KEYS.map((k) => ({ key: k, label: EVIDENCE_KINDS[k] })),
        assessmentStatuses: ASSESSMENT_STATUSES.map((k) => ({ key: k, label: ASSESSMENT_LABELS[k] })),
        canEdit: isProjectLead(req) || (await hasPerm(req, 'manage_data_model')),
        objectives: catalog.objectives.map((x) => ({ ...x, latestAssessment: assessmentView(latest.get(x.key)) })),
      });
    }),
  );

  r.post(
    '/audit-objectives/seed',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      await assertCatalogEditor(req);
      const body = req.body || {};
      const reason = reasonFrom(body);
      const replace = body.replace === true;
      const before = await prisma.auditObjectiveCatalog.findUnique({ where: { projectId: pid } });
      if (before && !replace)
        throw bad('Katalog zaten tohumlanmış; yeniden tohumlamak için replace: true gönderin.', 409, 'CATALOG_EXISTS');
      await projectTx(pid, async (tx) => {
        const cat = await materializeTx(tx, pid, req, { replace });
        await audit(tx, pid, {
          action: 'AUDIT_OBJECTIVES_SEED',
          entityType: 'auditObjectiveCatalog',
          entityId: pid,
          actor: actorOf(req),
          newValue: auditValue({ source: cat.source, version: cat.version, replace }),
          reason,
          message: `Amaç kataloğu profilden tohumlandı (${cat.source}${replace ? ', yerine' : ''}).`,
        });
      });
      res.status(201).json(await loadCatalog(prisma, pid));
    }),
  );

  r.put(
    '/audit-objectives/levels',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      await assertCatalogEditor(req);
      const body = req.body || {};
      const reason = reasonFrom(body);
      const levels = normalizeLevels(body.levels);
      await projectTx(pid, async (tx) => {
        const before = await materializeTx(tx, pid, req);
        await bumpTx(tx, pid, req, { levels });
        await audit(tx, pid, {
          action: 'AUDIT_OBJECTIVES_LEVELS',
          entityType: 'auditObjectiveCatalog',
          entityId: pid,
          actor: actorOf(req),
          oldValue: auditValue(before.levels),
          newValue: auditValue(levels),
          reason,
          message: `Amaç kataloğu seviye listesi güncellendi: ${levels.join(', ') || '(boş)'}.`,
        });
      });
      res.json(await loadCatalog(prisma, pid));
    }),
  );

  r.post(
    '/audit-objectives',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      await assertCatalogEditor(req);
      const body = req.body || {};
      const reason = reasonFrom(body);
      const data = normalizeObjective(body);
      await projectTx(pid, async (tx) => {
        await materializeTx(tx, pid, req);
        const count = await tx.auditObjective.count({ where: { projectId: pid } });
        if (count >= LIMITS.objectives)
          throw bad(`Katalog en fazla ${LIMITS.objectives} amaç içerebilir.`, 400, 'LIMIT_EXCEEDED');
        const dup = await tx.auditObjective.findFirst({ where: { projectId: pid, key: data.key } });
        if (dup) throw bad('Bu anahtarla bir amaç zaten var.', 409, 'OBJECTIVE_EXISTS');
        await tx.auditObjective.create({
          data: { projectId: pid, levels: [], checks: [], evidence: [], sortIndex: (count + 1) * 10, ...data },
        });
        await bumpTx(tx, pid, req);
        await audit(tx, pid, {
          action: 'AUDIT_OBJECTIVE_CREATE',
          entityType: 'auditObjective',
          entityId: data.key,
          actor: actorOf(req),
          newValue: auditValue(data),
          reason,
          message: `Amaç eklendi: ${data.tableRef} / ${data.rowRef || ''}.`,
        });
      });
      const catalog = await loadCatalog(prisma, pid);
      res.status(201).json(catalog.objectives.find((x) => x.key === data.key));
    }),
  );

  r.patch(
    '/audit-objectives/:key',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const key = String(req.params.key);
      await assertCatalogEditor(req);
      const body = req.body || {};
      const reason = reasonFrom(body);
      const { key: _ignored, ...data } = normalizeObjective(body, { partial: true });
      await projectTx(pid, async (tx) => {
        await materializeTx(tx, pid, req);
        const row = await tx.auditObjective.findFirst({ where: { projectId: pid, key } });
        if (!row) throw bad('Amaç bulunamadı.', 404, 'OBJECTIVE_NOT_FOUND');
        await tx.auditObjective.update({ where: { id: row.id }, data });
        await bumpTx(tx, pid, req);
        await audit(tx, pid, {
          action: 'AUDIT_OBJECTIVE_UPDATE',
          entityType: 'auditObjective',
          entityId: key,
          actor: actorOf(req),
          oldValue: auditValue(view(row)),
          newValue: auditValue(data),
          reason,
          message: `Amaç güncellendi: ${row.tableRef} / ${row.rowRef}.`,
        });
      });
      const catalog = await loadCatalog(prisma, pid);
      res.json(catalog.objectives.find((x) => x.key === key));
    }),
  );

  r.delete(
    '/audit-objectives/:key',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const key = String(req.params.key);
      await assertCatalogEditor(req);
      const reason = reasonFrom(req.body || {});
      await projectTx(pid, async (tx) => {
        await materializeTx(tx, pid, req);
        const row = await tx.auditObjective.findFirst({ where: { projectId: pid, key } });
        if (!row) throw bad('Amaç bulunamadı.', 404, 'OBJECTIVE_NOT_FOUND');
        await tx.auditObjective.delete({ where: { id: row.id } });
        await bumpTx(tx, pid, req);
        await audit(tx, pid, {
          action: 'AUDIT_OBJECTIVE_DELETE',
          entityType: 'auditObjective',
          entityId: key,
          actor: actorOf(req),
          oldValue: auditValue(view(row)),
          reason,
          message: `Amaç katalogdan çıkarıldı: ${row.tableRef} / ${row.rowRef} (elle değerlendirmeler korunur).`,
        });
      });
      res.json({ deleted: true, key });
    }),
  );

  r.post(
    '/audit-objectives/:key/assessment',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const row = await writeAssessment(req, pid, String(req.params.key), req.body);
      res.status(201).json(assessmentView(row));
    }),
  );

  r.get(
    '/audit-objectives/:key/assessments',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      await assertPerm(req, 'read');
      const level = currentClearance() ?? 5;
      const rows = await prisma.$queryRaw`
        SELECT id, "projectId", "objectiveKey", "packageId", status, note, "fileId", "clearanceLevel",
               "assessedBy", "assessedByName", "createdAt"
          FROM "AuditObjectiveAssessment" a
         WHERE "projectId" = ${pid} AND "objectiveKey" = ${String(req.params.key)}
           AND "clearanceLevel" <= ${level}::int AND ${packageGateSql(level)}
         ORDER BY "createdAt" DESC, id DESC LIMIT 200`;
      res.json({ data: rows.map(assessmentView) });
    }),
  );

  return r;
}
