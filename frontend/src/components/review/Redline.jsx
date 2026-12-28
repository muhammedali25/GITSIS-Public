// ============================================================================
//  Redline.jsx — Sunucunun kelime düzeyi farkını (WordDiff: { ops, stats, truncated })
//  kırmızı çizgi olarak çizer. Erişilebilirlik: renk tek başına değildir — eklenen
//  metin <ins> + altı çizili, silinen <del> + üstü çizili; ekran okuyucu için
//  "eklendi / silindi" gizli etiketleri vardır. Görünüm: "satır içi" ya da
//  "yan yana" (sol: önceki, sağ: yeni). Metin düz metin olarak çizilir (HTML değil).
// ============================================================================
import { useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import TableDiff from '../rich/TableDiff.jsx'
import { changedValue, insertedValue } from '../spec/history/versionMotion.jsx'

const INS = 'rounded-sm bg-ui-ok-bg px-0.5 text-ui-ok underline decoration-2 underline-offset-2'
const DEL = 'rounded-sm bg-ui-err-bg px-0.5 text-ui-err line-through decoration-2'

function InlineOps({ ops, t, version }) {
  return (
    <p
      className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-ui-text"
      data-testid="redline-inline"
    >
      {ops.map((o, i) =>
        o.op === 'ins' ? (
          <ins key={i} className={version ? INS + ' gs-diff-piece' : INS} data-testid="redline-ins">
            <span className="sr-only">{t('review.redline.insStart')}</span>
            {version ? insertedValue(ops, i) : o.text}
            <span className="sr-only">{t('review.redline.insEnd')}</span>
          </ins>
        ) : o.op === 'del' ? (
          <del key={i} className={version ? DEL + ' gs-diff-piece' : DEL} data-testid="redline-del">
            <span className="sr-only">{t('review.redline.delStart')}</span>
            {o.text}
            <span className="sr-only">{t('review.redline.delEnd')}</span>
          </del>
        ) : (
          <span key={i}>{o.text}</span>
        ),
      )}
    </p>
  )
}

function SideBySide({ ops, t }) {
  return (
    <div className="grid grid-cols-2 gap-2" data-testid="redline-side">
      <div>
        <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
          {t('review.redline.before')}
        </div>
        <p className="whitespace-pre-wrap break-words rounded-md border border-ui-line bg-ui-surface-2 p-2 text-[13px] leading-relaxed">
          {ops
            .filter((o) => o.op !== 'ins')
            .map((o, i) =>
              o.op === 'del' ? (
                <del key={i} className={DEL}>
                  {o.text}
                </del>
              ) : (
                <span key={i}>{o.text}</span>
              ),
            )}
        </p>
      </div>
      <div>
        <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
          {t('review.redline.after')}
        </div>
        <p className="whitespace-pre-wrap break-words rounded-md border border-ui-line bg-ui-surface-2 p-2 text-[13px] leading-relaxed">
          {ops
            .filter((o) => o.op !== 'del')
            .map((o, i) =>
              o.op === 'ins' ? (
                <ins key={i} className={INS}>
                  {o.text}
                </ins>
              ) : (
                <span key={i}>{o.text}</span>
              ),
            )}
        </p>
      </div>
    </div>
  )
}

/**
 * diff: sunucu WordDiff'i; yoksa (metin dışı alan) `before`/`after` düz değerleri gösterilir.
 * defaultMode: 'inline' | 'side'. `compact` anahtarı gizler (dar yan panel: satır içi).
 */
export default function Redline({
  diff,
  before,
  after,
  defaultMode = 'inline',
  compact = false,
  version = false,
  // Sürüm/baseline farklarında tablo alanın yanında, önerilerde kelime farkının içindedir.
  tables = null,
  tableComparisonIncomplete = false,
  formattingOnly = false,
}) {
  const { t } = useLang()
  const [mode, setMode] = useState(defaultMode)
  const tableChanges = tables ?? diff?.tables
  const wordChanges = Array.isArray(diff?.textOutsideTables?.ops) ? diff.textOutsideTables : diff
  const onlyFormat = Boolean(formattingOnly || diff?.formattingOnly)
  const tableLimit = (tableComparisonIncomplete || diff?.tableComparisonIncomplete) && (
    <p className="text-xs text-ui-text-2" data-testid="table-diff-content-limit">
      {t('p7.tablediff.parseLimit')}
    </p>
  )
  const formatBadge = onlyFormat && (
    <span
      data-testid="formatting-only"
      title={t('p7.formattingOnly.hint')}
      className="inline-flex items-center gap-1 rounded bg-ui-info-bg px-1.5 py-0.5 text-[11px] font-semibold text-ui-info"
    >
      <span aria-hidden="true">Aa</span>
      {t('p7.formattingOnly')}
    </span>
  )
  const structureNote = diff?.structureChanged && (
    <p className="text-xs text-ui-text-2" data-testid="structure-changed">
      {t('review.redline.structureChanged')}
    </p>
  )
  if (!wordChanges?.ops) {
    return (
      <div className="grid gap-1 text-[13px]" data-testid="redline-plain">
        {formatBadge && <div>{formatBadge}</div>}
        {structureNote}
        <p className="rounded-md bg-ui-err-bg px-2 py-1 text-ui-err">
          <span className="font-semibold">{t('review.redline.before')}: </span>
          <del className={version ? 'gs-diff-piece' : undefined}>
            {before || t('review.redline.empty')}
          </del>
        </p>
        <p className="rounded-md bg-ui-ok-bg px-2 py-1 text-ui-ok">
          <span className="font-semibold">{t('review.redline.after')}: </span>
          <ins className={version ? 'gs-diff-piece' : undefined}>
            {version && after ? changedValue(before, after) : after || t('review.redline.empty')}
          </ins>
        </p>
        {tableLimit}
        <TableDiff tables={tableChanges} />
      </div>
    )
  }
  const { ops, stats, truncated } = wordChanges
  return (
    <div data-testid="redline">
      <div className="mb-1.5 flex flex-wrap items-center gap-2 text-[11px] text-ui-text-3">
        <span data-testid="redline-stats">
          {t('review.redline.stats', {
            ins: stats?.inserted ?? 0,
            del: stats?.deleted ?? 0,
          })}
        </span>
        {truncated && <span className="text-ui-warn">{t('review.redline.truncated')}</span>}
        {formatBadge}
        {!compact && (
          <span
            role="group"
            aria-label={t('review.redline.mode')}
            className="ml-auto inline-flex rounded-md bg-ui-surface-3 p-0.5"
          >
            {['inline', 'side'].map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
                data-testid={`redline-mode-${m}`}
                className={`ui-focus h-6 rounded px-2 text-[11px] font-semibold ${
                  mode === m ? 'bg-ui-surface text-ui-text shadow-e1' : 'text-ui-text-2'
                }`}
              >
                {t(`review.redline.mode.${m}`)}
              </button>
            ))}
          </span>
        )}
      </div>
      {structureNote}
      {mode === 'side' && !compact ? (
        <SideBySide ops={ops} t={t} />
      ) : (
        <InlineOps ops={ops} t={t} version={version} />
      )}
      {tableLimit}
      <TableDiff tables={tableChanges} />
    </div>
  )
}
