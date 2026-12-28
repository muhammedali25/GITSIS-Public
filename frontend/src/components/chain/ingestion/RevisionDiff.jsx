// ============================================================================
//  RevisionDiff.jsx — Müşteri belgesi revizyon farkı (13 §6): durum rozetleri (yeni / değişti / aynı /
//  taşındı / yeniden numaralandı / bölündü / birleşti / onaylı-kilitli), kelime düzeyinde kırmızı çizgi
//  (sunucu `wordDiff`; yoksa yerel), süzgeç düğmeleri (sayaçlarla) ve "kaynakta kaldırıldı" listesi.
//  Kaldırılan maddeler ASLA silinmez: gereksinim kalır, "kaynakta kaldırıldı" olarak işaretlenir.
//  Madde başına karar (gereksinim / bilgi / başlık / reddet) ayıklama tablosundaki mevcut karar
//  denetimidir: "reddet" değişen maddenin güncellenmemesi anlamına gelir.
// ============================================================================
import { useMemo } from 'react'
import { Badge } from '../../ui/index.js'
import { useLang } from '../../../context/LanguageContext.jsx'
import Redline from '../../review/Redline.jsx'
import { wordDiff } from '../chainUtils.js'
import { plannedMethodCodes } from '../../../utils/plannedMethods.js'
import { DIFF_STATES, diffCounts } from '../../../utils/templateUtils.js'
import { StoredImages } from './RichConflict.jsx'

const TONE = {
  new: 'ok',
  changed: 'warn',
  unchanged: 'neutral',
  removed: 'err',
  moved: 'info',
  renumbered: 'info',
  split: 'violet',
  merged: 'violet',
}
const COUNT_KEY = {
  new: 'chain.ing.diff.nNew',
  changed: 'chain.ing.diff.nChanged',
  unchanged: 'chain.ing.diff.nUnchanged',
  removed: 'chain.ing.diff.nRemoved',
  moved: 'tpl.diff.nMoved',
  renumbered: 'tpl.diff.nRenumbered',
  split: 'tpl.diff.nSplit',
  merged: 'tpl.diff.nMerged',
}
const LABEL_KEY = {
  new: 'chain.ing.diff.new',
  changed: 'chain.ing.diff.changed',
  unchanged: 'chain.ing.diff.unchanged',
  removed: 'tpl.diff.removed',
  moved: 'tpl.diff.moved',
  renumbered: 'tpl.diff.renumbered',
  split: 'tpl.diff.split',
  merged: 'tpl.diff.merged',
}
export const diffLabelKey = (state) => LABEL_KEY[state]

const KINDS = ['image', 'table', 'text', 'item']
/** Tablo, görsel, metin ya da madde. */
export const contentKind = (kind, t) => t(`imp.rev.kind.${KINDS.includes(kind) ? kind : 'text'}`)

/** Yeni dosyada olmayan içerik: türü, bölümü ve metni ya da küçük resmi. Burada hiçbir şey silinmez. */
export function RemovedList({ items = [], projectId }) {
  const { t } = useLang()
  if (!items.length) return null
  return (
    <details
      data-testid="missing-items"
      className="rounded-md border border-ui-line bg-ui-surface-2 text-[13px]"
    >
      <summary className="ui-focus cursor-pointer rounded-md px-3 py-2 font-semibold text-ui-text-2">
        {t('imp.rev.missing', { n: items.length })}
      </summary>
      <ul className="max-h-72 space-y-2 overflow-y-auto border-t border-ui-line px-3 py-2">
        {items.map((item) => (
          <li key={item.nodeId} className="min-w-0 break-words text-ui-text">
            <span className="font-semibold">{contentKind(item.kind, t)}</span>
            {(item.section || item.clauseNo) && (
              <span className="text-ui-text-2">
                {' · '}
                {[item.clauseNo, item.section].filter(Boolean).join(' ')}
              </span>
            )}
            {item.text && <span className="block text-ui-text-2">{item.text}</span>}
            <StoredImages projectId={projectId} ids={item.images} size="max-h-20" />
            {item.mergedInto && (
              <span className="block text-xs text-ui-text-2">{t('tpl.diff.mergedInto')}</span>
            )}
          </li>
        ))}
      </ul>
    </details>
  )
}

/** Satır rozetleri: birincil durum + taşındı / yeniden numaralandı / onaylı. `plain`: yüzde yazılmaz. */
export function DiffBadges({ cand, plain = false }) {
  const { t, lang } = useLang()
  const d = cand.diff
  if (!d) return null
  return (
    <div className="space-y-1" data-testid="diff-badges">
      <div className="flex flex-wrap items-center gap-1">
        <Badge tone={TONE[d.status] || 'neutral'}>
          {t(LABEL_KEY[d.status] || LABEL_KEY.changed)}
        </Badge>
        {d.moved && <Badge tone="info">{t('tpl.diff.moved')}</Badge>}
        {d.renumbered && <Badge tone="info">{t('tpl.diff.renumbered')}</Badge>}
        {d.locked && (
          <Badge tone="err" title={t('tpl.diff.lockedHint')}>
            {t('chain.ing.diff.locked')}
          </Badge>
        )}
      </div>
      {d.methodChanged && (
        <p className="text-xs text-ui-text-2">
          {lang === 'en' ? 'Verification method' : 'Doğrulama yöntemi'}{' '}
          {plannedMethodCodes(d.previousMethod, lang) || '—'} →{' '}
          {plannedMethodCodes(cand.plannedVerificationMethod, lang)}
        </p>
      )}
      {d.renumbered && d.previousClauseNo && (
        <p className="text-[11px] text-ui-text-3" data-testid="diff-prev-no">
          {t('tpl.diff.wasNo', { no: d.previousClauseNo })}
        </p>
      )}
      {d.status === 'split' && d.splitInto?.length > 0 && (
        <p className="text-[11px] text-ui-text-3">
          {t('tpl.diff.splitInto', { n: d.splitInto.length })}
        </p>
      )}
      {d.status === 'new' && d.splitFromTextId && (
        <p className="text-[11px] text-ui-text-3">
          {t('tpl.diff.splitFrom', { id: d.splitFromTextId })}
        </p>
      )}
      {d.status === 'merged' && d.mergedFrom?.length > 0 && (
        <p className="text-[11px] text-ui-text-3">
          {t('tpl.diff.mergedFrom', { n: d.mergedFrom.length })}
        </p>
      )}
      {!plain && d.similarity != null && d.match === 'similarity' && (
        <p className="text-[11px] text-ui-text-3">
          {t('tpl.diff.similarity', { p: Math.round(d.similarity * 100) })}
        </p>
      )}
    </div>
  )
}

/** Değişen / bölünen / birleşen maddenin kelime düzeyinde farkı (sunucu ops'u; yoksa yerel). */
export function DiffBody({ cand }) {
  const { t } = useLang()
  const d = cand.diff
  const ops = d?.wordDiff?.ops
  const local = useMemo(
    () => (ops ? null : wordDiff(d?.previousText || '', cand.text)),
    [ops, d?.previousText, cand.text],
  )
  if (!d || d.status === 'new' || d.status === 'unchanged') return null
  if (ops?.length)
    return (
      <div
        data-testid="word-diff"
        className="mt-1 rounded bg-ui-surface-2 px-1.5 py-1"
        data-source="server"
      >
        {d.diffTruncated && (
          <p role="status" className="text-xs text-ui-warn">
            {t('transfer.shortDiff')}
          </p>
        )}
        <Redline compact diff={d.wordDiff} />
      </div>
    )
  if (!d.previousText) return null
  return (
    <p
      data-testid="word-diff"
      className="mt-1 rounded bg-ui-surface-2 px-1.5 py-1 text-[12px] leading-snug"
    >
      {d.diffTruncated && (
        <span role="status" className="block text-xs text-ui-warn">
          {t('transfer.shortDiff')}
        </span>
      )}
      {local.map((p, i) =>
        p.type === 'same' ? (
          <span key={i}>{p.text}</span>
        ) : p.type === 'del' ? (
          <del key={i} className="bg-ui-err-bg text-ui-err">
            {p.text}
          </del>
        ) : (
          <ins key={i} className="bg-ui-ok-bg text-ui-ok no-underline">
            {p.text}
          </ins>
        ),
      )}
    </p>
  )
}

/** Özet şeridi: sayaç düğmeleri (süzgeç) + kaldırılanlar listesi + açıklama. */
export default function RevisionSummary({ diff, active, onFilter, removedOpen, onToggleRemoved }) {
  const { t } = useLang()
  const counts = diffCounts(diff)
  const removed = diff?.removedItems || []
  return (
    <div
      className="mx-4 mb-2 rounded-md border border-ui-line bg-ui-surface px-3 py-1.5 text-[12px]"
      data-testid="diff-summary"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-semibold text-ui-text-2">{t('chain.ing.diff.title')}</span>
        {counts.map(({ key, value }) => {
          const isRemoved = key === 'removed'
          const on = isRemoved ? removedOpen : active === key
          if (!value && !['new', 'changed', 'unchanged', 'removed'].includes(key)) return null
          return (
            <button
              key={key}
              type="button"
              aria-pressed={on}
              data-testid={isRemoved ? 'removed-toggle' : `diff-tile-${key}`}
              onClick={() => (isRemoved ? onToggleRemoved() : onFilter(on ? '' : key))}
              className={`ui-focus rounded ${on ? 'ring-2 ring-ui-accent' : ''}`}
            >
              <Badge tone={TONE[key]}>{t(COUNT_KEY[key], { n: value })}</Badge>
            </button>
          )
        })}
        {active && (
          <button
            type="button"
            onClick={() => onFilter('')}
            className="ui-focus ml-1 rounded text-[11px] font-semibold text-ui-accent-soft-fg underline"
          >
            {t('tpl.diff.clearFilter')}
          </button>
        )}
      </div>
      {!!diff?.headingChanges?.length && (
        <details
          className="mt-1 text-xs"
          open={diff.headingChanges.some((row) => row.conflict) || undefined}
        >
          <summary className="cursor-pointer font-semibold">
            {t('transfer.headingChanges')} ({diff.headingChanges.length})
          </summary>
          <ul className="max-h-40 space-y-1 overflow-y-auto">
            {diff.headingChanges.map((row) => (
              <li key={row.id} className="break-words">
                {row.no} {row.before && <del>{row.before}</del>} → {row.after}{' '}
                {row.conflict && <strong>{t('transfer.headingConflict')}</strong>}
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="mt-1 text-[11px] text-ui-text-3" data-testid="diff-removed-note">
        {t('tpl.diff.removedNote')}
      </p>
      {removedOpen && (
        <ul data-testid="removed-list" className="mt-1.5 space-y-1 border-t border-ui-line pt-1.5">
          {removed.length === 0 && (
            <li className="text-ui-text-3">{t('chain.ing.diff.noneRemoved')}</li>
          )}
          {removed.map((r) => (
            <li key={r.nodeId} className="flex flex-wrap gap-2">
              <span className="w-20 shrink-0 font-mono text-ui-text-2">{r.clauseNo || '—'}</span>
              <span className="w-24 shrink-0 font-mono text-ui-text-3">{r.textId || ''}</span>
              <span className="min-w-0 flex-1 text-ui-text">{r.text}</span>
              {r.mergedInto && <Badge tone="violet">{t('tpl.diff.mergedInto')}</Badge>}
              <Badge tone="err">{t('tpl.diff.markedRemoved')}</Badge>
            </li>
          ))}
          <li className="text-[11px] text-ui-text-3">{t('chain.ing.diff.removedHint')}</li>
        </ul>
      )}
    </div>
  )
}

export { DIFF_STATES }
