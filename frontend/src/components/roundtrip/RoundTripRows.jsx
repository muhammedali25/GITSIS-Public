// ============================================================================
//  RoundTripRows.jsx — S2 "önce azalt, gerektiğinde göster": Word gidiş-dönüş raporunun satırları.
//  Bir satır başlangıçta yalnız işlemi ve kısa kimliğini, kısa değişiklik cümlesini (S1'in
//  `changeSentence` işlevi, aynı kurallar) ve varsa uyarısını gösterir; uyarı her zaman açıktır.
//  Kırmızı çizgili fark aynı satırda açılır / kapanır: düğme aynı öğe olarak kalır (odak yerinde),
//  açık satırlar liste durumunda tutulur, başka hiçbir durum (mod seçimi vb.) yeniden kurulmaz.
//
//  Seçili uygulama (T2-B, 13 §8.4): sunucu kuru çalıştırmada `opId` + `planHash` verdiyse her
//  UYGULANABİLİR satırda (düzenleme / ekleme / silinen blok / yorum) onay kutusu çıkar; bayat ya da
//  atlanan satırda kutu yoktur, nedeni uyarı olarak görünür. `opId` yoksa (eski yanıt) kutu hiç yok.
// ============================================================================
import { useId, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button } from '../ui/index.js'
import Redline from '../review/Redline.jsx'
import { changeSentence } from '../review/nextStep.js'
import { wordDiff } from '../chain/chainUtils.js'
import { saveBlob } from '../../utils/download.js'
import { TPL_ERROR_CODES } from '../../utils/templateUtils.js'
import { reviewText } from './reviewText.js'

const ADDED_QUOTE = 80
const RICH_REASONS = [
  'ROUNDTRIP_RICH_UNVERIFIED',
  'ROUNDTRIP_RICH_ATOM_MISMATCH',
  'ROUNDTRIP_RICH_UNAVAILABLE',
]

/** Düz metin farkı -> Redline'ın beklediği { ops, stats } (kelime sayımıyla). */
export const redlineDiff = (a, b) => {
  const ops = wordDiff(a || '', b || '').map((p) => ({
    op: p.type === 'same' ? 'eq' : p.type === 'del' ? 'del' : 'ins',
    text: p.text,
  }))
  const words = (op) =>
    ops.filter((o) => o.op === op).reduce((n, o) => n + (o.text.match(/\S+/g) || []).length, 0)
  return { ops, stats: { inserted: words('ins'), deleted: words('del'), unchanged: words('eq') } }
}

/** Atlama / uyarı kodunun metni; bilinmeyen kodda kodun kendisi. */
export function roundTripReason(reason, t) {
  if (!reason) return ''
  if (reviewText(reason)) return reviewText(reason)
  if (reason === 'ROUNDTRIP_RECOMPUTE_PENDING') return t('tpl.rt.recomputePending')
  if (reason === 'ROUNDTRIP_REGION_UNVERIFIED') return t('tpl.rt.rich.region')
  if (RICH_REASONS.includes(reason)) return t(`tpl.rt.rich.${reason}`)
  if (reason === 'ROUNDTRIP_DUPLICATE_FIELD') return t(`rtReduce.reason.${reason}`)
  if (TPL_ERROR_CODES.includes(reason)) return t(`tpl.err.${reason}`)
  return reason
}

const isEdit = (c) => c.op === 'edit' || c.op === 'stale'
const APPLICABLE = ['edit', 'added', 'deleted', 'comments']
/** Seçilebilir (yazma üretebilen) işlem mi? Bayat / atlanan satır seçilemez. */
export const isSelectable = (c) => Boolean(c.opId) && APPLICABLE.includes(c.op)
/** Sunucu seçili uygulamayı destekliyor mu (her işlemde `opId` + plan özeti)? */
export const supportsSelection = (dry) =>
  Boolean(dry?.planHash) && (dry.changes || []).length > 0 && dry.changes.every((c) => c.opId)
const hasValues = (c) => isEdit(c) && (c.oldValue != null || c.newValue != null)

// changeSentence alan adını `review.anchor.field.*` anahtarından okur; gidiş-dönüş alanları için
// kendi adlarımıza yönlendirilir (mantık kopyalanmaz).
const sentenceT = (t) => (key, vars) =>
  key.startsWith('review.anchor.field.')
    ? t(`rtReduce.field.${key.slice('review.anchor.field.'.length)}`)
    : t(key, vars)

/** Satırın kısa cümlesi; söylenecek kanıtlanabilir bir şey yoksa `null`. */
export function rowSentence(c, t) {
  if (c.formatOnly) return reviewText('format')
  if (hasValues(c) && (c.oldValue?.length || 0) + (c.newValue?.length || 0) > 4000)
    return reviewText('large')
  if (hasValues(c))
    return changeSentence(sentenceT(t), {
      fields: [{ field: c.field, diff: redlineDiff(c.oldValue, c.newValue) }],
    })
  if (c.op === 'added' && c.text) {
    const text = String(c.text).trim()
    return t('rtReduce.added', {
      text: text.length > ADDED_QUOTE ? `${text.slice(0, ADDED_QUOTE).trimEnd()}…` : text,
    })
  }
  if (c.op === 'deleted') return t('tpl.rt.deletedHint')
  if (c.op === 'comments' && c.commentIds?.length)
    return t('rtReduce.comments', { n: c.commentIds.length })
  return null
}

/** Satırın her zaman görünen uyarıları (bayat, atlanma nedeni, sunucu iletisi). */
export function rowWarnings(c, t) {
  const out = []
  if (c.op === 'stale') out.push(t('tpl.rt.staleHint'))
  if (c.op === 'stale' && c.comparison && c.comparison !== 'incoming')
    out.push(reviewText(c.comparison))
  if (c.reason && !(c.op === 'stale' && c.reason === 'STALE'))
    out.push(roundTripReason(c.reason, t))
  for (const issue of c.issues || []) out.push(roundTripReason(issue, t))
  if (c.message && !reviewText(c.reason)) out.push(c.message)
  return out
}

const addedText = (c) => (c.op === 'added' ? String(c.text || '').trim() : '')
const rowHasDetail = (c) =>
  hasValues(c) ||
  addedText(c).length > ADDED_QUOTE ||
  (c.authors || []).length > 0 ||
  c.richContent === 'preserved'

const TONE = { edit: 'warn', added: 'ok', deleted: 'err', stale: 'err', skip: 'err' }

function RevisionDetails({ change }) {
  const c = change
  if (c.currentValue === undefined) return null
  const columns = [
    ['original', c.oldValue, c.baseVersion],
    ['current', c.currentValue, c.currentVersion],
    ['returned', c.newValue],
  ]
  return (
    <div className="space-y-2 text-ui-text" data-testid="rt-comparison">
      <dl className="grid min-w-0 gap-2 md:grid-cols-3">
        {columns.map(([name, value, version]) => (
          <div className="min-w-0 rounded border border-ui-line p-2" key={name}>
            <dt className="font-semibold text-ui-text-2">
              {reviewText(name)} {version != null && `· v${version}`}
            </dt>
            <dd className="max-h-60 overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere]">
              {value || '—'}
            </dd>
          </div>
        ))}
      </dl>
      {c.cells?.length > 0 && (
        <p className="break-words text-xs text-ui-text-2">
          {reviewText('cells')} · {c.cells.map((x) => `${x.table}/${x.row}/${x.column}`).join(', ')}
        </p>
      )}
      {c.cellLimit && <p className="text-xs text-ui-warn">{reviewText('limited')}</p>}
    </div>
  )
}

/**
 * Tek satır. `open` / `onToggle` listeden gelir. `children`: satır sonu (ör. sonuç bağı).
 * `detailNote`: açılan ayrıntının üstünde gösterilecek kaynak notu.
 */
export function ChangeRow({
  c,
  open,
  onToggle,
  testId = 'rt-change',
  detailNote,
  children,
  selection = null,
}) {
  const { t } = useLang()
  const id = useId()
  const authors = c.authors || []
  const sentence = rowSentence(c, t)
  const warnings = rowWarnings(c, t)
  const text = addedText(c)
  const longText = text.length > ADDED_QUOTE
  const diff = hasValues(c)
  const preserved = c.richContent === 'preserved'
  const hasDetail = rowHasDetail(c)
  const label = diff
    ? t(open ? 'rtReduce.diff.hide' : 'rtReduce.diff.open')
    : t(open ? 'rtReduce.detail.hide' : 'rtReduce.detail.open')
  return (
    <li
      data-testid={testId}
      data-op={c.op}
      data-status={c.status}
      className={`min-w-0 rounded-md border px-3 py-2 text-[13px] ${warnings.length ? 'border-ui-err/40 bg-ui-err-bg' : 'border-ui-line bg-ui-surface'}`}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        {selection && (
          <label className="ui-check-hit">
            <input
              type="checkbox"
              checked={selection.checked}
              onChange={(e) => selection.onChange(e.target.checked)}
              aria-label={t('rtSelect.row', {
                label: [t(`tpl.rt.op.${c.op}`), c.code, c.field && t(`tpl.rt.field.${c.field}`)]
                  .filter(Boolean)
                  .join(' · '),
              })}
              data-testid="rt-row-select"
              className="ui-focus h-4 w-4 shrink-0 rounded"
            />
          </label>
        )}
        <Badge tone={TONE[c.op] || 'info'}>{t(`tpl.rt.op.${c.op}`)}</Badge>
        {c.code && <span className="font-mono text-[12px] font-semibold">{c.code}</span>}
        {!diff && c.field && (
          <span className="text-[11px] text-ui-text-2">{t(`tpl.rt.field.${c.field}`)}</span>
        )}
        {sentence && (
          <span
            className="min-w-0 flex-1 basis-48 break-words text-ui-text"
            data-testid="rt-sentence"
          >
            {sentence}
          </span>
        )}
        {children}
        {hasDetail && (
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={open}
            aria-controls={id}
            aria-label={c.code ? `${label} — ${c.code}` : label}
            onClick={onToggle}
            data-testid="rt-row-toggle"
            className="ml-auto shrink-0"
          >
            {label}
          </Button>
        )}
      </div>
      {warnings.map((w, i) => (
        <p
          key={i}
          className="mt-1 break-words text-[12px] text-ui-err"
          data-testid="rt-row-warning"
        >
          <span className="font-bold">{t('rtReduce.warning')}: </span>
          {w}
        </p>
      ))}
      {hasDetail && open && (
        <div id={id} className="mt-2 min-w-0 space-y-1.5" data-testid="rt-row-detail">
          {detailNote && <p className="text-[12px] text-ui-text-2">{detailNote}</p>}
          {diff && <RevisionDetails change={c} />}
          {diff && !c.formatOnly && <Redline compact diff={redlineDiff(c.oldValue, c.newValue)} />}
          {longText && (
            <p className="whitespace-pre-wrap break-words text-[13px] text-ui-text">{text}</p>
          )}
          {authors.length > 0 && (
            <p className="text-[12px] text-ui-text-2" data-testid="rt-authors">
              {t('tpl.rt.authors', { names: authors.join(', ') })}
            </p>
          )}
          {preserved && <p className="text-[12px] text-ui-text-2">{t('tpl.rt.rich.preserved')}</p>}
        </div>
      )}
    </li>
  )
}

const keyOf = (c, i) => c.opId || `${c.entityId || 'x'}-${c.field || c.op}-${i}`

/**
 * Kuru çalıştırma: planlanan işlemler. Açık satırlar burada tutulur. `selection`
 * ({ selected: Set<opId>, onChange(nextSet) }) verilirse uygulanabilir satırlarda onay kutusu çıkar;
 * verilmezse (sunucu `opId` döndürmedi) seçim hiç sunulmaz.
 */
export function ChangeList({ changes, selection = null }) {
  const { t } = useLang()
  const [open, setOpen] = useState(() => new Set())
  const [limit, setLimit] = useState(60)
  const [attention, setAttention] = useState(false)
  const needsReview = (c) => c.op === 'skip' || c.op === 'stale'
  const keys = changes.map(keyOf)
  const visible = changes.map((c, i) => ({ c, i })).filter(({ c }) => !attention || needsReview(c))
  const page = visible.slice(0, limit)
  const detailKeys = page.filter(({ c }) => rowHasDetail(c)).map(({ i }) => keys[i])
  const allOpen = detailKeys.length > 0 && detailKeys.every((k) => open.has(k))
  const toggle = (k) =>
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(k)) next.delete(k)
      else next.add(k)
      return next
    })
  const selectableIds = selection ? changes.filter(isSelectable).map((c) => c.opId) : []
  const selectedN = selectableIds.filter((id) => selection.selected.has(id)).length
  const pick = (id, on) => {
    const next = new Set(selection.selected)
    if (on) next.add(id)
    else next.delete(id)
    selection.onChange(next)
  }
  return (
    <div className="space-y-2" data-testid="rt-changes">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-ui-text-2">
          {t('rtReduce.planned', { n: changes.length })}
        </p>
        {changes.some(needsReview) && (
          <label className="ui-check-hit flex items-center gap-1 text-xs text-ui-text">
            <input
              type="checkbox"
              checked={attention}
              onChange={(e) => setAttention(e.target.checked)}
            />
            {reviewText('review')}
          </label>
        )}
        {selectableIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-2" data-testid="rt-select-bar">
            <span
              className="text-xs font-semibold tabular-nums text-ui-text-2"
              data-testid="rt-select-count"
              aria-live="polite"
            >
              {t('rtSelect.count', { n: selectedN, total: selectableIds.length })}
            </span>
            <Button
              size="sm"
              disabled={attention || selectedN === selectableIds.length}
              onClick={() => selection.onChange(new Set(selectableIds))}
              data-testid="rt-select-all"
            >
              {t('rtSelect.all')}
            </Button>
            <Button
              size="sm"
              disabled={selectedN === 0}
              onClick={() => selection.onChange(new Set())}
              data-testid="rt-select-none"
            >
              {t('rtSelect.none')}
            </Button>
          </div>
        )}
        {detailKeys.length > 0 && (
          <Button
            size="sm"
            aria-pressed={allOpen}
            onClick={() => setOpen(allOpen ? new Set() : new Set(detailKeys))}
            data-testid="rt-all-toggle"
          >
            {t(allOpen ? 'rtReduce.all.hide' : 'rtReduce.all.open')}
          </Button>
        )}
      </div>
      <ul className="space-y-2" aria-label={t('tpl.rt.changes')}>
        {page.map(({ c, i }) => (
          <ChangeRow
            key={keys[i]}
            c={c}
            open={open.has(keys[i])}
            onToggle={() => toggle(keys[i])}
            selection={
              selection && isSelectable(c)
                ? { checked: selection.selected.has(c.opId), onChange: (on) => pick(c.opId, on) }
                : null
            }
          />
        ))}
      </ul>
      {visible.length > limit && (
        <Button size="sm" onClick={() => setLimit(limit + 60)}>
          {reviewText('more')} · {limit} / {visible.length}
        </Button>
      )}
    </div>
  )
}

const matchKey = (r) => `${r.entityType || ''}:${r.entityId || ''}:${r.field || ''}`

/**
 * İçe alma sonrası: uygulanmayan (atlanan) satırlar, nedeni açık. Aynı dosyanın kuru çalıştırma
 * raporunda eşleşen düzenleme varsa farkı yerinde açılır (kaynağı belirtilerek).
 */
export function SkippedList({ results, changes = [] }) {
  const { t } = useLang()
  const [open, setOpen] = useState(() => new Set())
  const [limit, setLimit] = useState(60)
  const planned = new Map()
  const repeated = new Set()
  for (const c of changes) {
    if (!isEdit(c) || !c.entityId) continue
    const k = matchKey(c)
    if (planned.has(k)) repeated.add(k)
    planned.set(k, c)
  }
  const rows = results
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => r.status === 'skipped')
    .map(({ r, i }) => {
      const k = matchKey(r)
      const dry = r.entityId && isEdit(r) && !repeated.has(k) ? planned.get(k) : null
      return {
        key: `${k}-${i}`,
        dry: Boolean(dry),
        c: dry ? { ...dry, ...r } : r,
      }
    })
  if (!rows.length)
    return (
      <p className="text-[13px] text-ui-text-2" data-testid="rt-result-none-skipped">
        {t('rtReduce.result.noAttention')}
      </p>
    )
  return (
    <div className="space-y-2" data-testid="rt-result-skipped">
      <p className="text-xs font-semibold text-ui-text-2">
        {t('rtReduce.result.attention', { n: rows.length })}
      </p>
      <ul className="space-y-2">
        {rows.slice(0, limit).map(({ key, c, dry }) => (
          <ChangeRow
            key={key}
            c={c}
            testId="rt-skipped-row"
            open={open.has(key)}
            detailNote={dry ? t('rtReduce.result.dryDiff') : null}
            onToggle={() =>
              setOpen((prev) => {
                const next = new Set(prev)
                if (next.has(key)) next.delete(key)
                else next.add(key)
                return next
              })
            }
          />
        ))}
      </ul>
      {rows.length > limit && (
        <Button size="sm" onClick={() => setLimit(limit + 60)}>
          {reviewText('more')} · {limit} / {rows.length}
        </Button>
      )}
    </div>
  )
}

/** Çözümlenen özgün dosya: adı ve tarayıcıdaki kopyanın indirilmesi (sunucu dosyayı saklamaz). */
export function OriginalFile({ file }) {
  const { t } = useLang()
  if (!file) return null
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 text-[12px] text-ui-text-2">
      <span className="min-w-0 break-all" data-testid="rt-original-name">
        {t('rtReduce.file', { name: file.name })}
      </span>
      <Button
        size="sm"
        title={t('rtReduce.file.note')}
        onClick={() => saveBlob(file, file.name)}
        data-testid="rt-original"
      >
        {t('rtReduce.file.download')}
      </Button>
    </div>
  )
}
