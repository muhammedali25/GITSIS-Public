// ============================================================================
//  ChangesControls.jsx — Belge başlığındaki TEK "Değişiklikler" denetimi (aç / kapa + sayı rozeti:
//  bekleyenler ve son bakışınızdan beri başkalarının değişiklikleri), "öneri olarak
//  düzenliyorsunuz" sakin çipi, karşılaştırma noktası seçeneği ve belgede yüzen önceki / sonraki
//  değişiklik gezgini. Karşılaştırma noktası ve liste paneldedir (ChangesPanel).
// ============================================================================
import Mark from '../../common/Mark.jsx'
import { useLang } from '../../../context/LanguageContext.jsx'
import { Tooltip } from '../../ui/index.js'
import { baselineShort } from '../../baselines/baselineUtils.js'
import '../../../styles/motion-changes.css'

/** Başlık denetimi. `onOpen`: panel açılırken (ör. başka sağ paneli kapatmak için). */
export function ChangesControl({ api, onOpen }) {
  const { t } = useLang()
  if (!api.enabled) return null
  const pressed = Boolean(api.modeOn)
  const parts = [
    api.pendingCount > 0 ? t('bd.toggle.pending', { n: api.pendingCount }) : '',
    api.visitCount > 0 ? t('bd.visit.count', { n: api.visitCount }) : '',
  ].filter(Boolean)
  const name = [t('bd.control'), ...parts].join(', ')
  return (
    <Tooltip label={t('bd.toggle.hint')}>
      <button
        type="button"
        aria-pressed={pressed}
        aria-label={name}
        onClick={() => {
          if (api.toggleChanges()) onOpen?.()
        }}
        className={`ui-focus inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-[13px] font-semibold ${
          pressed
            ? 'border-ui-accent bg-ui-accent-soft text-ui-accent-soft-fg'
            : 'border-ui-line bg-ui-surface text-ui-text-2 hover:bg-ui-surface-3'
        }`}
        data-testid="show-changes-toggle"
      >
        <span aria-hidden="true">±</span>
        <span>{t('bd.control')}</span>
        {parts.length > 0 && (
          <span
            aria-hidden="true"
            className="inline-flex items-center gap-1 rounded-full bg-ui-surface-3 px-1.5 text-xs font-semibold tabular-nums text-ui-text"
            data-testid="show-changes-count"
          >
            {api.pendingCount > 0 && (
              <span className="text-ui-warn" data-testid="show-changes-pending">
                ◷{api.pendingCount}
              </span>
            )}
            {api.visitCount > 0 && (
              <span className="text-ui-info" data-testid="show-changes-visit">
                +{api.visitCount}
              </span>
            )}
          </span>
        )}
      </button>
    </Tooltip>
  )
}

/** Yönetici olmayanın düzenlemeleri bekleyen değişiklik olur: başlıkta sakin çip, açıklaması ipucunda. */
export function EditsPendingIndicator({ show }) {
  const { t } = useLang()
  if (!show) return null
  return (
    <Tooltip label={t('bd.pending.indicatorHint')}>
      <span
        className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full border border-ui-line px-2 text-xs text-ui-text-2"
        tabIndex={0}
        aria-label={`${t('bd.pending.indicator')}: ${t('bd.pending.indicatorHint')}`}
        data-testid="edits-pending-indicator"
      >
        <span aria-hidden="true">✎</span>
        <span aria-hidden="true">{t('bd.pending.indicator')}</span>
      </span>
    </Tooltip>
  )
}

export function sinceOptions(doc, sel, t) {
  const opts = []
  if (doc?.approvalRound) opts.push({ value: 'round', label: t('bd.since.round') })
  opts.push({ value: 'lastApproval', label: t('bd.since.lastApproval') })
  opts.push({ value: 'visit', label: t('bd.since.visit') })
  if (doc?.lastBaseline?.id)
    opts.push({
      value: `baseline:${doc.lastBaseline.id}`,
      label: t('bd.since.baseline', { name: baselineShort(doc.lastBaseline) }),
    })
  opts.push({ value: 'date', label: t('bd.since.date') })
  if (sel?.value === 'mine') opts.push({ value: 'mine', label: t('bd.since.mine') })
  if (!opts.some((o) => o.value === sel?.value) && sel?.value)
    opts.unshift({ value: sel.value, label: sel.value })
  return opts
}

/**
 * Yüzen gezgin: kaydırma alanının altına yapışık (sticky), belge akışında yer kaplamaz. Belge
 * ağacının (role=tree) DIŞINDA çizilir.
 */
export function ChangeNavigator({ ids, current, onGo }) {
  const { t } = useLang()
  if (!ids.length) return null
  const at = ids.indexOf(current)
  const go = (d) => {
    const i = at < 0 ? (d > 0 ? 0 : ids.length - 1) : (at + d + ids.length) % ids.length
    onGo(ids[i])
  }
  const btn =
    'ui-focus inline-flex h-7 min-w-[28px] items-center justify-center rounded-md px-1.5 text-[13px] font-semibold text-ui-text-2 hover:bg-ui-surface-3'
  return (
    <div className="pointer-events-none sticky bottom-3 z-20 flex justify-end">
      <nav
        aria-label={t('bd.nav.label')}
        className="pointer-events-auto inline-flex items-center gap-1 rounded-lg border border-ui-line bg-ui-surface px-1 py-0.5 shadow-e2"
        data-testid="change-navigator"
      >
        <Tooltip label={t('bd.nav.prev')}>
          <button
            type="button"
            className={btn}
            aria-label={t('bd.nav.prev')}
            onClick={() => go(-1)}
            data-testid="change-prev"
          >
            <span aria-hidden="true">‹</span>
          </button>
        </Tooltip>
        <span className="text-xs tabular-nums text-ui-text-3" aria-live="polite">
          {t('bd.nav.pos', { i: at < 0 ? '–' : at + 1, n: ids.length })}
        </span>
        <Tooltip label={t('bd.nav.next')}>
          <button
            type="button"
            className={btn}
            aria-label={t('bd.nav.next')}
            onClick={() => go(1)}
            data-testid="change-next"
          >
            <span aria-hidden="true">
              <Mark>›</Mark>
            </span>
          </button>
        </Tooltip>
      </nav>
    </div>
  )
}
