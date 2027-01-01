import { formatTime } from '../../../utils/format.js'
import { useLang } from '../../../context/LanguageContext.jsx'
import { Button } from '../../ui/index.js'
import StatusText from '../../ui/StatusText.jsx'

export default function WritingSaveStatus({ state, unsaved, error, manual, onRetry }) {
  const { t } = useLang()
  const offline = state?.phase === 'offline' && !error && unsaved
  const automatic = !manual && state?.mode === 'auto'
  const saving = state?.phase === 'saving' && !error
  const saved = !unsaved && !error && state?.phase === 'saved' && state.at != null
  const reason = state?.reason
  const hint = reason && reason !== 'state' ? t('ep.auto.why.' + reason) : ''
  const enabled = t('spec.s.autosaveOn')
  const name = saving ? 'saving' : unsaved ? 'unsaved' : saved ? 'saved' : 'idle'

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <span role="status" aria-live="polite" aria-atomic="true" data-testid="wr-save-status">
        <StatusText name={name}>
          {saving ? (
            t('wr.saving')
          ) : unsaved ? (
            <span data-testid="wr-dirty">
              {offline ? t('ep.auto.offline') : t('spec.edit.unsaved')}
              {error || offline
                ? t('spec.s.yourDraftStaysHereWhileThe')
                : automatic
                  ? ' · ' + enabled
                  : state || manual
                    ? ' · ' +
                      [hint, reason !== 'pending' && t('ep.auto.manual')].filter(Boolean).join(' ')
                    : null}
            </span>
          ) : saved ? (
            <>
              {t('wr.saved')} ·{' '}
              <time dateTime={new Date(state.at).toISOString()}>{formatTime(state.at)}</time>
            </>
          ) : automatic ? (
            enabled
          ) : (
            hint
          )}
        </StatusText>
      </span>
      {offline && automatic && onRetry && (
        <Button size="sm" onClick={onRetry} data-testid="wr-auto-retry">
          {t('cell.fail.retry')}
        </Button>
      )}
    </div>
  )
}
