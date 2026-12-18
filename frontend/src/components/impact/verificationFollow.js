// ============================================================================
//  verificationFollow.js — "Etkiden doğrulamaya" salt okunur takibin saf
//  yardımcıları (S3). Etkilenen TEK bir gereksinim için: onu doğrulayan testler
//  ve yöntem bazlı doğrulama faaliyetleri (K11: A / I / D) → her biri için kanıt
//  durumu. React yoktur, yazma yolu yoktur; yalnız sunucunun verdiğini okur.
//
//  Karar dayanakları (tahmin yok; veri yetmezse `unknown`):
//    test     : GET …/testcases/:id/runs → `latestValidRunId`, `runs[].stale`,
//               `runs[].result`, `runs[].executedAt`
//               + doğrulama bağının `linkSuspect` değeri (etki ucu, derinlik 1)
//               + gereksinimin son İÇERİK değişikliği
//                 (GET …/requirements/:id/versions: `contentChanged`, `cosmetic`,
//                 `changedAt`).
//    faaliyet : GET …/requirements/:id/verification-activities → `current`
//               (sunucu, kaydın özetini gereksinimin güncel içeriğiyle
//               karşılaştırır), `result`, `requirementVersion`.
//
//  Testin kendi içeriğine göre geçerli `Passed` koşumu, DEĞİŞMİŞ gereksinimin
//  karşılandığını tek başına kanıtlamaz: bağ şüpheliyse ya da koşum
//  gereksinimin son içerik değişikliğinden eskiyse durum `unreviewed` olur,
//  `valid` olmaz.
// ============================================================================

import { joinPlannedMethods, parsePlannedMethods } from '../../utils/plannedMethods.js'

export const FOLLOW_STATES = [
  'failed',
  'unreviewed',
  'stale',
  'missing',
  'blocked',
  'unknown',
  'valid',
]
export const NON_TEST_METHODS = ['D', 'A', 'C', 'I']
export const RUN_PREVIEW = 8

const time = (value) => {
  const n = value ? Date.parse(value) : NaN
  return Number.isFinite(n) ? n : null
}

/**
 * Gereksinimin son içerik değişikliği: en yeni, kozmetik olmayan ve içerik
 * özeti bir öncekinden farklı (ya da ilk) sürüm. Okunamıyorsa `null`.
 */
export function lastContentChange(versionsPayload) {
  const versions = versionsPayload?.versions
  if (!Array.isArray(versions) || !versions.length) return null
  // Güncel sürümün kaydı yoksa liste eksiktir: son değişiklik bilinemez.
  if (versionsPayload.currentRecorded === false) return null
  const sorted = [...versions].sort((a, b) => (b.version ?? 0) - (a.version ?? 0))
  const hit = sorted.find((v) => v.cosmetic !== true && v.contentChanged !== false)
  if (!hit || time(hit.changedAt) == null) return null
  return { version: hit.version, at: hit.changedAt }
}

/**
 * Tek test için kanıt durumu.
 * @returns {{ state, reason, run }} run = kararı belirleyen son geçerli koşum
 */
export function testEvidence({ runsPayload, linkSuspect, lastChange }) {
  if (!runsPayload || !Array.isArray(runsPayload.runs))
    return { state: 'unknown', reason: 'runsUnreadable', run: null }
  const { runs } = runsPayload
  if (!runs.length) return { state: 'missing', reason: 'noRuns', run: null }
  // Sunucu güncel içerik özetini veremediyse (`stale: null`) geçerlilik bilinmez.
  if (runs.every((r) => r.stale == null))
    return { state: 'unknown', reason: 'validityUnknown', run: null }
  const run =
    runs.find((r) => r.id === runsPayload.latestValidRunId && r.stale === false) ||
    (runsPayload.latestValidRunId == null ? null : runs.find((r) => r.stale === false)) ||
    null
  if (!run) return { state: 'stale', reason: 'testChanged', run: null }
  if (run.result === 'Failed') return { state: 'failed', reason: 'failed', run }
  if (run.result === 'Blocked') return { state: 'blocked', reason: 'blocked', run }
  if (run.result !== 'Passed') return { state: 'unknown', reason: 'resultUnknown', run }
  const ranAt = time(run.executedAt)
  const changedAt = lastChange ? time(lastChange.at) : null
  const older = ranAt != null && changedAt != null && ranAt < changedAt
  if (linkSuspect) return { state: 'unreviewed', reason: older ? 'changed' : 'suspect', run }
  if (ranAt == null || changedAt == null) return { state: 'unknown', reason: 'changeUnknown', run }
  if (older) return { state: 'unreviewed', reason: 'olderRun', run }
  return { state: 'valid', reason: 'passed', run }
}

/** Tek faaliyet türü için kanıt durumu (temsilci kayıt: güncel olan, yoksa en yeni). */
export function activityEvidence(records) {
  const record = records.find((r) => r.current === true) || records[0]
  if (!record) return { state: 'missing', reason: 'noRecord', record: null }
  if (record.current !== true)
    return {
      state: 'stale',
      reason: record.result === 'Passed' ? 'passedBefore' : 'before',
      record,
    }
  if (record.result === 'Passed') return { state: 'valid', reason: 'passed', record }
  if (record.result === 'Failed') return { state: 'failed', reason: 'failed', record }
  if (record.result === 'Blocked') return { state: 'blocked', reason: 'blocked', record }
  return { state: 'unknown', reason: 'resultUnknown', record }
}

// Planlanan yöntem(ler): kanonik virgüllü metin ("T", "T,A"); yoksa null, okunamadıysa undefined.
// Hiç bilinen anahtar içermeyen beklenmedik değer ham metniyle korunur (gösterim için).
const methodOf = (requirement) => {
  if (!requirement) return undefined // okunamadı
  const raw = String(requirement.plannedVerificationMethod || '')
    .trim()
    .toUpperCase()
  return joinPlannedMethods(raw) || raw || null
}

/**
 * Takip modeli. `source` yükleyicinin (verificationFollowService) çıktısıdır;
 * okunamayan parça `null` gelir.
 *
 * rows[].kind: 'test' | 'activity' | 'missingTest' | 'missingActivity'
 *            | 'missingAny' | 'activitiesUnreadable'
 */
export function buildFollow({ requirement, impact, versions, activities, runsByTest = {} }) {
  const planned = methodOf(requirement)
  const lastChange = lastContentChange(versions)
  const rows = []

  const tests = (impact?.nodes || []).filter(
    (n) => n.entityType === 'testcase' && n.direction === 'down' && n.id && !n.redacted,
  )
  for (const node of tests) {
    const runsPayload = runsByTest[node.id] ?? null
    const linkSuspect = Boolean(node.reason?.linkSuspect)
    const evidence = testEvidence({ runsPayload, linkSuspect, lastChange })
    rows.push({
      key: `test:${node.id}`,
      kind: 'test',
      id: node.id,
      code: node.code,
      title: node.title,
      state: evidence.state,
      reason: evidence.reason,
      run: evidence.run,
      runs: runsPayload?.runs || [],
      latestValidRunId: runsPayload?.latestValidRunId ?? null,
      linkSuspect,
      link: node.reason || null,
    })
  }

  // Sunucunun verdiği sayı: görme / okuma yetkisi dışındaki doğrulayıcılar.
  // Kimlik, tür ya da durum türetilmez.
  const hidden = Math.max(0, Number(impact?.redacted?.down ?? 0) || 0)
  const moreTests = impact?.nextOffset != null

  const activityList = Array.isArray(activities?.data) ? activities.data : null
  const families = new Set()
  if (activityList) {
    const byType = new Map()
    for (const record of activityList) {
      if (!byType.has(record.activityTypeKey)) byType.set(record.activityTypeKey, [])
      byType.get(record.activityTypeKey).push(record)
    }
    for (const [typeKey, records] of byType) {
      const evidence = activityEvidence(records)
      families.add(evidence.record.family)
      rows.push({
        key: `activity:${typeKey}`,
        kind: 'activity',
        id: typeKey,
        code: typeKey,
        family: evidence.record.family,
        nameTr: evidence.record.typeNameTr,
        nameEn: evidence.record.typeNameEn,
        state: evidence.state,
        reason: evidence.reason,
        record: evidence.record,
        records,
      })
    }
  } else if (activities !== undefined) {
    rows.push({
      key: 'activities:unreadable',
      kind: 'activitiesUnreadable',
      state: 'unknown',
      reason: 'activitiesUnreadable',
    })
  }
  const moreActivities = Boolean(activities?.nextCursor)

  // Beklenen ama bulunmayan kanıt. Gizli doğrulayıcı varken "test yok" denmez.
  // Planlanan HER yöntem için ayrı bakılır (çoklu seçim).
  const plannedKeys = parsePlannedMethods(planned)
  for (const key of plannedKeys) {
    if (!NON_TEST_METHODS.includes(key) || !activityList || families.has(key)) continue
    // Daha eski sayfalarda bu yönteme ait kayıt olabilir: o durumda "eksik" denmez.
    rows.push({
      key: `missing:${key}`,
      kind: 'missingActivity',
      family: key,
      state: moreActivities ? 'unknown' : 'missing',
      reason: moreActivities ? 'activityPaged' : 'noActivity',
    })
  }
  if (plannedKeys.includes('T') && !tests.length && !hidden)
    rows.push({ key: 'missing:T', kind: 'missingTest', state: 'missing', reason: 'noTest' })
  if (!rows.length && !hidden)
    rows.push(
      planned === undefined
        ? { key: 'missing:any', kind: 'missingAny', state: 'unknown', reason: 'plannedUnknown' }
        : { key: 'missing:any', kind: 'missingAny', state: 'missing', reason: 'nothing' },
    )

  const rank = (row) => FOLLOW_STATES.indexOf(row.state)
  rows.sort((a, b) => rank(a) - rank(b))
  const counts = Object.fromEntries(FOLLOW_STATES.map((s) => [s, 0]))
  for (const row of rows) counts[row.state] += 1

  return {
    planned,
    lastChange,
    version: requirement?.version ?? versions?.currentVersion ?? null,
    rows,
    counts,
    hidden,
    moreTests,
    moreActivities,
  }
}

/** Özet için sıfır olmayan durum sayıları, önem sırasıyla: [[state, n], …]. */
export const stateCounts = (follow) =>
  FOLLOW_STATES.map((s) => [s, follow?.counts?.[s] || 0]).filter(([, n]) => n > 0)
