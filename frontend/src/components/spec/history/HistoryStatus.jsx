import { useLang } from '../../../context/LanguageContext.jsx'
import { Button } from '../../ui/index.js'

export function HistoryStatus({ state, loadingKey, errorKey }) {
  const { t } = useLang()
  if (state.error) {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-md bg-ui-err-bg p-2">
        <p role="alert" className="text-sm text-ui-err">
          {t(errorKey)}
        </p>
        <Button size="sm" onClick={state.retry} className="motion-reduce:transition-none">
          {t('app.retry')}
        </Button>
      </div>
    )
  }
  if (!state.loading) return null
  return (
    <p role="status" className="text-sm text-ui-text-3">
      {t(loadingKey)}
    </p>
  )
}

export function HistoryMore({ shown, total, active, onMore }) {
  const { t } = useLang()
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-ui-text-3">
      <p role="status">{t('docHistory.position', { shown, total })}</p>
      <Button
        size="sm"
        aria-disabled={!active}
        onClick={active ? onMore : undefined}
        className="aria-disabled:cursor-not-allowed aria-disabled:opacity-60 motion-reduce:transition-none"
      >
        {t('docHistory.more')}
      </Button>
    </div>
  )
}
