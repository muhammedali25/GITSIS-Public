// ============================================================================
//  UndoToast.jsx  —  Silme sonrasi ekranin alt-ortasinda beliren "Geri Al"
//  bildirimi (snackbar). Silme sunucuda ZATEN yapilmistir; "Geri Al" restore
//  ucunu cagirir. Ayrica sunucu hatasini ve atlanan (kilitli) kayit sayisini
//  gosterir.
// ============================================================================
import { TOOL_ICONS } from './actionIcons.js'
import { IconTrash } from './Icons.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { hierarchyErrorKey } from '../../utils/hierarchyOps.js'

export default function UndoToast({
  open,
  count = 1,
  secondsLeft = 5,
  total = 5,
  onUndo,
  error = null,
  errorCode = null,
  skipped = [],
  onDismiss,
}) {
  const { t } = useLang()
  const skippedCount = skipped?.length || 0
  if (!open && !error && skippedCount === 0) return null

  const pct = Math.max(0, Math.min(100, (secondsLeft / total) * 100))

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-[100] flex justify-center px-4">
      <div className="pointer-events-auto w-full max-w-md overflow-hidden rounded-xl border border-slate-700 bg-slate-900 text-white shadow-2xl ring-1 ring-black/20 dark:border-slate-600">
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 bg-rose-600 px-4 py-2 text-sm font-semibold"
          >
            <span className="min-w-0 flex-1">
              {t('bulk.undo.error', {
                msg: hierarchyErrorKey(errorCode) ? t(hierarchyErrorKey(errorCode)) : error,
              })}
            </span>
            <button onClick={onDismiss} className="shrink-0 text-xs underline">
              {t('common.close')}
            </button>
          </div>
        )}
        {skippedCount > 0 && (
          <div
            role="status"
            className="flex items-start gap-2 bg-amber-500/90 px-4 py-2 text-sm font-semibold text-slate-900"
          >
            <span className="min-w-0 flex-1">
              {t('bulk.undo.skipped', { count: skippedCount })}
            </span>
            {!open && (
              <button onClick={onDismiss} className="shrink-0 text-xs underline">
                {t('common.close')}
              </button>
            )}
          </div>
        )}
        {open && (
          <div className="flex items-center gap-3 px-4 py-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-500/20 text-rose-300">
              <IconTrash size={18} />
            </span>
            <div className="min-w-0 flex-1">
              <p role="status" aria-live="polite" className="text-sm font-semibold">
                {t('bulk.undo.deleted', { count })}
              </p>
              <p className="text-xs text-slate-300">{t('bulk.undo.hint', { s: secondsLeft })}</p>
            </div>
            <button
              onClick={onUndo}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-sm font-bold text-white transition-colors hover:bg-white/20"
            >
              <TOOL_ICONS.undo size={16} /> {t('bulk.undo.btn')}
            </button>
          </div>
        )}
        {/* geri sayim cubugu */}
        {open && (
          <div className="h-1 w-full bg-slate-700">
            <div
              className="h-full bg-rose-400 transition-[width] duration-1000 ease-linear"
              style={{ width: `${pct}%` }}
            />
          </div>
        )}
      </div>
    </div>
  )
}
