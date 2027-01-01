// ============================================================================
//  ProgressBar.jsx — Döngü ilerleme çubuğu (16 §4 `Progress`): geçti / kaldı / engelli / koşulmadı tek
//  yığılmış çubukta; bayat sayısı ayrı rozet. Renkler tema değişkenlerinden (açık / koyu); renk tek başına
//  anlam taşımaz: altındaki sayı dizgisi ve `title` her dilimi söyler.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { formatPercent } from '../../utils/percent.js'

const SEGMENTS = [
  ['passed', 'bg-ui-ok', 's10.prog.passed'],
  ['failed', 'bg-ui-err', 's10.prog.failed'],
  ['blocked', 'bg-ui-warn', 's10.prog.blocked'],
  ['notRun', 'bg-ui-neutral/40', 's10.prog.notRun'],
]

export default function ProgressBar({ progress, compact = false }) {
  const { t } = useLang()
  if (!progress) return null
  const total = progress.total || 0
  const label = SEGMENTS.map(([k, , key]) => `${t(key)}: ${progress[k] ?? 0}`).join(' · ')
  return (
    <div data-testid="cycle-progress" className="min-w-0">
      <div
        role="img"
        aria-label={`${label} (${t('s10.prog.total')}: ${total})`}
        title={label}
        className="ot-cubuk flex h-2.5 w-full overflow-hidden rounded-full bg-ui-surface-3"
      >
        {total > 0 &&
          SEGMENTS.map(([k, cls]) =>
            progress[k] ? (
              <span
                key={k}
                data-seg={k}
                className={cls}
                style={{ width: `${(progress[k] / total) * 100}%` }}
              />
            ) : null,
          )}
      </div>
      {!compact && (
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-ui-text-2">
          <span data-testid="prog-passed">
            {t('s10.prog.passed')} {progress.passed ?? 0}
          </span>
          <span data-testid="prog-failed">
            {t('s10.prog.failed')} {progress.failed ?? 0}
          </span>
          <span data-testid="prog-blocked">
            {t('s10.prog.blocked')} {progress.blocked ?? 0}
          </span>
          <span data-testid="prog-notRun">
            {t('s10.prog.notRun')} {progress.notRun ?? 0}
          </span>
          {progress.stale > 0 && (
            <span className="font-semibold text-ui-violet" data-testid="prog-stale">
              {t('s10.prog.stale')} {progress.stale}
            </span>
          )}
          <span className="ml-auto text-ui-text-3" data-testid="prog-percent">
            {formatPercent(Math.round(progress.percentExecuted ?? 0))} {t('s10.prog.executed')}
          </span>
        </p>
      )}
    </div>
  )
}
