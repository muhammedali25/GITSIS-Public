// ============================================================================
//  PartNoCheckCard.jsx — "Parça No tutarlılığı" (2b-3, Y-7: Proje ayarları › Tutarlılık).
//  GET /part-numbers/check: bulgu yoksa "tutarlı"; varsa bulgu tablosu (PartNoIssuePanel).
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import { Button } from '../ui/index.js'
import { checkPartNumbers } from '../../services/dataService.js'
import PartNoIssuePanel from './PartNoIssuePanel.jsx'

export default function PartNoCheckCard() {
  const { t } = useLang()
  const { activeProjectId } = useProject()
  const [state, setState] = useState({ status: 'loading', check: null })
  const load = useCallback(async () => {
    if (!activeProjectId) return
    setState({ status: 'loading', check: null })
    try {
      setState({ status: 'ready', check: await checkPartNumbers(activeProjectId) })
    } catch (e) {
      setState({ status: 'error', check: null, error: e?.message })
    }
  }, [activeProjectId])
  useEffect(() => {
    load()
  }, [load])
  const check = state.check
  const total = Number(check?.total) || 0
  return (
    <section className="card space-y-3 p-5" data-testid="partno-check" aria-labelledby="pn-h">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="pn-h" className="text-sm font-bold text-ui-text">
          {t('nav2.set.partNo.title')}
        </h3>
        {state.status === 'ready' && (
          <span
            data-testid="partno-status"
            className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
              total === 0 ? 'bg-ui-ok-bg text-ui-ok' : 'bg-ui-warn-bg text-ui-warn'
            }`}
          >
            {total === 0 ? t('hcheck.ok') : t('partno.issues', { n: total })}
          </span>
        )}
      </div>
      {state.status === 'loading' && (
        <p className="text-sm text-ui-text-3">{t('hcheck.loading')}</p>
      )}
      {state.status === 'error' && (
        <div className="flex items-center gap-3">
          <p role="alert" className="text-sm text-ui-err">
            {state.error || t('hcheck.loadError')}
          </p>
          <Button size="sm" onClick={load}>
            {t('hcheck.retry')}
          </Button>
        </div>
      )}
      {state.status === 'ready' && total === 0 && (
        <p className="text-sm text-ui-text-2">{t('nav2.set.partNo.ok')}</p>
      )}
      {state.status === 'ready' && total > 0 && check?.issues?.length > 0 && (
        <PartNoIssuePanel check={check} t={t} />
      )}
    </section>
  )
}
