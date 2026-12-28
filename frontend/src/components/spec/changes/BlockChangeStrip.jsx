// ============================================================================
//  BlockChangeStrip.jsx — Bloğun altındaki değişiklik şeridi: yapısal etiketler (Eklendi / Taşındı
//  / "…önerildi"), ana metin dışındaki alanların "alan: eski → yeni" satırları (tür değişimi
//  dahil; kimlikler adlarıyla) ve bekleyen değişikliklerin kararları (yönetici: ✓ / ✕; yazar:
//  Geri çek). Kişi kendi değişikliğini kabul edemez: düğme hiç çizilmez.
// ============================================================================
import Mark from '../../common/Mark.jsx'
import { useLang } from '../../../context/LanguageContext.jsx'
import { formatDateTime } from '../../../utils/format.js'
import { Badge, Tooltip } from '../../ui/index.js'
import '../../../styles/motion-changes.css'

/** Alan adı -> arayüz dilinde etiket (bilinmiyorsa sunucunun etiketi). */
export function fieldLabel(t, field, fallback) {
  if (!field) return fallback || ''
  if (field.startsWith('attributes.')) return fallback || field.slice(11)
  const key = `bd.field.${field}`
  const v = t(key)
  return v && v !== key ? v : fallback || field
}

export const valueText = (t, field, v) => {
  if (v === null || v === undefined || v === '') return t('bd.field.empty')
  const s = String(v)
  if (field === 'kind') {
    const key = `spec.kind.${s}`
    const label = t(key)
    return label && label !== key ? label : s
  }
  return s.length > 140 ? `${s.slice(0, 140)}…` : s
}

const TAG_KEY = {
  added: ['bd.change.added', 'bd.change.addedPending'],
  removed: ['bd.change.removed', 'bd.change.removedPending'],
  moved: ['bd.change.moved', 'bd.change.movedPending'],
}

export function pendingWhat(t, p) {
  if (p.kind === 'content')
    return t('bd.pending.content', { field: fieldLabel(t, p.field, p.field) })
  return t(TAG_KEY[p.kind]?.[1] || 'bd.change.pending')
}

const iconBtn =
  'ui-focus inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-[13px] font-bold'

/** Bekleyen kararın düğmeleri: ✓ / ✕ (yönetici, başkasının değişikliği) ya da Geri çek (yazar). */
export function PendingActions({ p, nodeId, onAction }) {
  const { t } = useLang()
  const what = pendingWhat(t, p)
  const click = (action) => (e) => {
    e.stopPropagation()
    onAction(action, p, nodeId)
  }
  return (
    <span className="inline-flex items-center gap-1">
      {p.canDecide && (
        <>
          <Tooltip label={t('bd.act.accept')}>
            <button
              type="button"
              className={`${iconBtn} border-ui-ok/50 text-ui-ok hover:bg-ui-ok-bg`}
              aria-label={`${t('bd.act.accept')}: ${what}`}
              onClick={click('accept')}
              data-testid={`tc-accept-${p.id}`}
            >
              <span aria-hidden="true">✓</span>
            </button>
          </Tooltip>
          <Tooltip label={t('bd.act.reject')}>
            <button
              type="button"
              className={`${iconBtn} border-ui-err/50 text-ui-err hover:bg-ui-err-bg`}
              aria-label={`${t('bd.act.reject')}: ${what}`}
              onClick={click('reject')}
              data-testid={`tc-reject-${p.id}`}
            >
              <span aria-hidden="true">
                <Mark>✕</Mark>
              </span>
            </button>
          </Tooltip>
        </>
      )}
      {p.canWithdraw && (
        <Tooltip label={t('bd.act.withdraw')}>
          <button
            type="button"
            className={`${iconBtn} border-ui-line text-ui-text-2 hover:bg-ui-surface-3`}
            aria-label={`${t('bd.act.withdraw')}: ${what}`}
            onClick={click('withdraw')}
            data-testid={`tc-withdraw-${p.id}`}
          >
            <span aria-hidden="true">↶</span>
          </button>
        </Tooltip>
      )}
    </span>
  )
}

const whoText = (authors) => (authors || []).map((a) => a.name || a.userId).join(', ')

export default function BlockChangeStrip({ change, nodeId, onAction }) {
  const { t } = useLang()
  if (!change) return null
  const tags = change.tags || []
  const other = change.marks?.other || []
  const pending = change.pending || []
  if (!tags.length && !other.length && !pending.length) return null
  return (
    <div
      className="tc-strip mt-1 flex flex-col gap-1 pl-2 text-xs text-ui-text-2"
      data-testid={`change-strip-${nodeId}`}
    >
      {tags.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {tags.map((tag) => (
            <Badge
              key={`${tag.kind}-${tag.pending}`}
              tone={tag.kind === 'removed' ? 'err' : tag.kind === 'added' ? 'ok' : 'info'}
              glyph={tag.kind === 'removed' ? '−' : tag.kind === 'added' ? '+' : '↕'}
              data-testid={`tc-tag-${tag.kind}${tag.pending ? '-pending' : ''}`}
            >
              {t(TAG_KEY[tag.kind][tag.pending ? 1 : 0])}
            </Badge>
          ))}
          {tags
            .filter((tag) => tag.kind === 'moved' && (tag.from || tag.to))
            .map((tag) => (
              <span key="hint" data-testid="tc-move-hint">
                {t('bd.moved.hint', { from: tag.from || '—', to: tag.to || '—' })}
              </span>
            ))}
        </div>
      )}
      {other.map((f) => (
        <p
          key={f.field}
          className={`tc-c${f.color} break-words`}
          data-testid={`tc-field-${f.field}`}
        >
          <span className="font-semibold">{fieldLabel(t, f.field, f.label)}:</span>{' '}
          <del className="tc-del tc-mark" data-pending={f.pending ? 'true' : undefined}>
            <span className="sr-only">{t('bd.mark.del')}</span>
            {valueText(t, f.field, f.before)}
          </del>
          {' → '}
          <ins className="tc-ins tc-mark" data-pending={f.pending ? 'true' : undefined}>
            <span className="sr-only">{t('bd.mark.ins')}</span>
            {valueText(t, f.field, f.after)}
          </ins>
          {f.name && (
            <span className="ml-1 text-ui-text-3">
              · {f.name}
              {f.at ? ` · ${formatDateTime(f.at)}` : ''}
            </span>
          )}
        </p>
      ))}
      {pending.map((p) => (
        <div
          key={p.id}
          className="flex flex-wrap items-center gap-x-2 gap-y-1"
          data-testid={`tc-pending-${p.id}`}
        >
          <PendingActions p={p} nodeId={nodeId} onAction={onAction} />
          <span className="min-w-0">
            <span className="sr-only">{pendingWhat(t, p)} · </span>
            {whoText(p.authors)}
            {p.lastAt ? ` · ${formatDateTime(p.lastAt)}` : ''}
          </span>
        </div>
      ))}
    </div>
  )
}
