// ============================================================================
//  impactUtils.js — Uçtan uca etki görünümünün saf yardımcıları (12 §1). Sunucu yanıtını
//  (ImpactResponse) görünüme hazırlar: düğüm sözlüğü, bayraklar, belgeye göre gruplama,
//  özet kartları ve derin bağ sorgusu. React yoktur; testle korunur.
// ============================================================================
import { typeLabel, linkNameOf } from '../../utils/valueLabels.js'

export const DIRECTIONS = ['up', 'down', 'both']
const DIR_ORDER = ['up', 'down', 'side']
export const DEFAULT_DEPTH = 10
export const MAX_DEPTH = 50
/** Etki sayfası sunucudan tek seferde bu kadar düğüm ister (en çok 1000). */
export const PAGE_LIMIT = 1000

// The page can contain only the first direction. Never treat an unloaded direction as empty.
export function directionCount(data, dir) {
  const total = data?.totals?.[dir]
  if (total !== undefined) return total
  const nodes = data?.nodes || []
  if (data?.nextOffset != null || (data?.total ?? data?.totals?.nodes) > nodes.length) return null
  return nodes.filter((n) => n.direction === dir && !n.redacted).length
}

export const clampDepth = (v) => {
  const n = Math.round(Number(v))
  if (!Number.isFinite(n)) return DEFAULT_DEPTH
  return Math.min(MAX_DEPTH, Math.max(1, n))
}

/** key -> ImpactNode sözlüğü (kökler dahil). */
export function nodeIndex(data) {
  const m = new Map()
  for (const n of data?.origins || []) m.set(n.key, n)
  for (const n of data?.nodes || []) m.set(n.key, n)
  return m
}

/** Düğümün bayrakları (tablo ve zincirde ikinci sinyal olarak gösterilir). */
export function nodeFlags(n) {
  const flags = []
  if ((n.baselines || []).some((b) => b.signed)) flags.push('signedBaseline')
  else if ((n.baselines || []).length) flags.push('baseline')
  if ((n.reviews || []).length) flags.push('openCampaign')
  if ((n.openProposals || []).length) flags.push('openProposal')
  if ((n.openFindings || []).length) flags.push('openFinding')
  if (n.approvals?.wouldReset > 0) flags.push('approvalReset')
  else if (n.direction !== 'origin' && n.approvalStatus === 'Approved') flags.push('approved')
  if (n.rerunNeeded) flags.push('rerun')
  if (n.reason?.linkSuspect) flags.push('linkSuspect')
  return flags
}

/** Düğümün kısa adı: tip etiketi (veri modeli) → yedek sunucu adı. */
export const nodeTypeText = (n, t) =>
  n.entityType === 'glossary' ? t('ie.glossary') : typeLabel(n.type, t) || n.typeName || ''

/** Neden cümlesi, arayüz dilinde. */
export function reasonSentence(n, lang) {
  const r = n?.reason
  if (!r) return ''
  return (lang === 'en' ? r.sentenceEn || r.sentenceTr : r.sentenceTr || r.sentenceEn) || ''
}
export const reasonLinkName = (n, t) =>
  n?.reason ? linkNameOf(n.reason.linkType, n.reason.linkTypeNameTr, t) : ''

/** Yol adımlarının okunur zinciri: "SW-014 → SYS-022 → [gizli] → MTS 3.2.4". */
export function pathText(path, hiddenLabel) {
  return (path || []).map((s) => (s.redacted ? hiddenLabel : s.code || s.id)).join(' → ')
}

/** Belgeye göre gruplama: [{ documentId, code, title, role, rows, up, down, side }]. */
export function groupByDocument(data) {
  const meta = new Map((data?.groups?.byDocument || []).map((g) => [g.documentId ?? null, g]))
  const groups = new Map()
  for (const n of data?.nodes || []) {
    const id = n.document?.documentId ?? null
    if (!groups.has(id)) {
      const m = meta.get(id) || {}
      groups.set(id, {
        documentId: id,
        code: m.code ?? n.document?.documentCode ?? null,
        title: m.title ?? n.document?.documentTitle ?? null,
        role: m.role ?? n.document?.documentRole ?? null,
        versionLabel: m.versionLabel ?? null,
        rows: [],
        up: 0,
        down: 0,
        side: 0,
      })
    }
    const g = groups.get(id)
    g.rows.push(n)
    if (n.direction === 'up' || n.direction === 'down' || n.direction === 'side')
      g[n.direction] += 1
  }
  const out = [...groups.values()]
  for (const g of out)
    g.rows.sort(
      (a, b) =>
        DIR_ORDER.indexOf(a.direction) - DIR_ORDER.indexOf(b.direction) ||
        (a.depth ?? 0) - (b.depth ?? 0) ||
        String(a.document?.sectionNumber || '').localeCompare(
          String(b.document?.sectionNumber || ''),
          undefined,
          { numeric: true },
        ) ||
        String(a.code).localeCompare(String(b.code), undefined, { numeric: true }),
    )
  // Belgesizler en sona.
  return out.sort(
    (a, b) =>
      (a.documentId === null) - (b.documentId === null) ||
      String(a.code).localeCompare(String(b.code)),
  )
}

/** Özet kartları (12 §1 `totals`). Her kart: { key, value, tone }. 0 olanlar da gösterilir. */
export function summaryCards(totals = {}) {
  const v = (k) => (totals[k] === null ? null : Number(totals[k]) || 0)
  const reviewCounts = ['openCampaigns', 'openProposals', 'openFindings'].map(v)
  const openReviews = reviewCounts.includes(null)
    ? null
    : reviewCounts.reduce((sum, count) => sum + count, 0)
  return [
    { key: 'requirements', value: v('requirements'), tone: 'accent' },
    { key: 'customerClauses', value: v('customerClauses'), tone: 'violet' },
    { key: 'testsToRerun', value: v('testsToRerun'), tone: v('testsToRerun') ? 'warn' : 'neutral' },
    { key: 'documents', value: v('documents'), tone: 'info' },
    {
      key: 'signedBaselines',
      value: v('signedBaselines'),
      tone: v('signedBaselines') ? 'warn' : 'neutral',
    },
    {
      key: 'approvalsToReset',
      value: v('approvalsToReset'),
      tone: v('approvalsToReset') ? 'warn' : 'neutral',
    },
    { key: 'owners', value: v('owners'), tone: 'neutral' },
    {
      key: 'openReviews',
      value: openReviews,
      tone: openReviews ? 'info' : 'neutral',
    },
  ]
}

/** Sunucunun `redacted` sayısı (yoksa totals.redacted). */
export const redactedTotal = (data) => Number(data?.redacted?.total ?? data?.totals?.redacted ?? 0)

/** Kısaltılmış (derinlik sınırı) gösterimi gerekli mi. */
export const isTruncated = (data) => Boolean(data?.truncated || data?.treeTruncated)

/** URL parametreleri <-> görünüm durumu (derin bağ). */
export function stateFromParams(params) {
  const dir = params.get('dir')
  const links = params.get('links')
  return {
    entityType: params.get('type') || 'requirement',
    entityId: params.get('id') || '',
    direction: DIRECTIONS.includes(dir) ? dir : 'both',
    depth: params.get('depth') ? clampDepth(params.get('depth')) : DEFAULT_DEPTH,
    linkTypes: links ? links.split(',').filter(Boolean) : [],
    view: params.get('view') === 'table' ? 'table' : 'chain',
  }
}
export function paramsFromState(s) {
  const q = new URLSearchParams()
  if (s.entityId) {
    q.set('type', s.entityType || 'requirement')
    q.set('id', s.entityId)
  }
  if (s.direction && s.direction !== 'both') q.set('dir', s.direction)
  if (s.depth && s.depth !== DEFAULT_DEPTH) q.set('depth', String(s.depth))
  if (s.linkTypes?.length) q.set('links', s.linkTypes.join(','))
  if (s.view === 'table') q.set('view', 'table')
  return q
}

/** Bir kayıt satırından etki varlık türü. */
export function entityTypeOfRow(row, kind) {
  if (kind === 'test' || kind === 'testcase') return 'testcase'
  if (kind === 'glossary') return 'glossary'
  if (kind === 'documentNode') return 'documentNode'
  return row?.entityType === 'testcase' || row?.steps ? 'testcase' : 'requirement'
}

/** `search` dizgisi (App.navigate): etki sayfası derin bağı. */
export function impactSearch(entityType, entityId, extra = {}) {
  return paramsFromState({
    entityType,
    entityId,
    direction: extra.direction || 'both',
    depth: extra.depth || DEFAULT_DEPTH,
    linkTypes: extra.linkTypes || [],
    view: extra.view || 'chain',
  }).toString()
}
