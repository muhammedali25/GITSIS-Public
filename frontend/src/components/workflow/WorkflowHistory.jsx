// ============================================================================
//  WorkflowHistory.jsx — Geçmiş sekmesinde "Yaşam döngüsü geçişleri" bölümü (5b, sözleşme 15 §4.3).
//  Değiştirilemez WorkflowTransition kayıtları (yeniden eskiye): zaman, geçiş, önceki → sonraki durum,
//  gerekçe, yapan, imza. `automatic` satırlar "otomatik (kilit açma)" olarak işaretlenir. Oy birliğiyle
//  onay durumuna giriş/çıkış türetildiği için burada satır üretmez.
// ============================================================================
import { useEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useApp } from '../../context/AppContext.jsx'
import { Badge } from '../ui/index.js'
import { getItemWorkflowHistory } from '../../services/workflowService.js'
import { cachedDefinitions, loadDefinitions } from '../../utils/workflowStore.js'
import { formatDateTime } from '../../utils/format.js'
import { RESERVED_TRANSITION_KEY, stateName } from '../../utils/workflow.js'

function resolver(defs, lang) {
  const byWf = new Map((defs?.workflows || []).map((w) => [w.key, w]))
  return {
    state: (wf, key) => {
      const s = byWf.get(wf)?.states?.find((x) => x.key === key)
      return s ? stateName(s, lang) : key
    },
    transition: (wf, key) => {
      const x = byWf.get(wf)?.transitions?.find((y) => y.key === key)
      return x ? stateName(x, lang) : key
    },
  }
}

// Ek A.4: otomatik geçiş anahtarları -> i18n (kilit açma `__reset` ayrı satırdır).
const AUTO_KEY = {
  __auto_review_closed: 'wf.hist.auto.review_closed',
  __auto_consensus: 'wf.hist.auto.consensus',
}

export default function WorkflowHistory({ entityType, entityId, version }) {
  const { t, lang } = useLang()
  const { projectId } = useApp()
  const [rows, setRows] = useState(null)
  const [error, setError] = useState(false)
  const [defs, setDefs] = useState(() => cachedDefinitions(projectId))

  useEffect(() => {
    let alive = true
    setRows(null)
    setError(false)
    ;(async () => {
      try {
        const [res, d] = await Promise.all([
          getItemWorkflowHistory(projectId, entityType, entityId),
          loadDefinitions(projectId),
        ])
        if (!alive) return
        setRows(res?.data || [])
        if (d) setDefs(d)
      } catch {
        if (alive) setError(true)
      }
    })()
    return () => {
      alive = false
    }
  }, [projectId, entityType, entityId, version])

  const names = resolver(defs, lang)
  return (
    <section data-testid="wf-history" aria-label={t('wf.history.title')} className="mb-4">
      <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        {t('wf.history.title')}
      </h3>
      {error ? (
        <p className="text-[13px] text-ui-err" role="alert">
          {t('wf.history.error')}
        </p>
      ) : rows === null ? (
        <p className="text-[13px] text-ui-text-3">{t('wf.history.loading')}</p>
      ) : rows.length === 0 ? (
        <p className="text-[13px] text-ui-text-3" data-testid="wf-history-empty">
          {t('wf.history.empty')}
        </p>
      ) : (
        <ol className="space-y-1.5">
          {rows.map((r) => (
            <li
              key={r.id}
              data-testid="wf-history-row"
              className="rounded-md border border-ui-line bg-ui-surface px-3 py-1.5 text-[13px]"
            >
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold text-ui-text">
                  {r.transition === RESERVED_TRANSITION_KEY
                    ? t('wf.history.reset')
                    : AUTO_KEY[r.transition]
                      ? t(AUTO_KEY[r.transition])
                      : names.transition(r.workflowKey, r.transition)}
                </span>
                <span className="text-ui-text-2">
                  {names.state(r.workflowKey, r.from)} → {names.state(r.workflowKey, r.to)}
                </span>
                {r.automatic && (
                  <Badge tone="info" glyph="⚙" data-testid="wf-history-auto">
                    {AUTO_KEY[r.transition] ? t(AUTO_KEY[r.transition]) : t('wf.history.automatic')}
                  </Badge>
                )}
                {r.signed && (
                  <Badge tone="ok" glyph="✎" title={r.signatureMeaning || undefined}>
                    {t('wf.history.signed')}
                  </Badge>
                )}
                <span className="ml-auto text-xs text-ui-text-3">
                  {formatDateTime(r.createdAt)}
                  {r.actor?.name ? ` · ${r.actor.name}` : ''}
                  {r.itemVersion != null ? ` · v${r.itemVersion}` : ''}
                </span>
              </div>
              {r.reason && (
                <p className="mt-0.5 text-xs text-ui-text-2" data-testid="wf-history-reason">
                  <span className="font-semibold">{t('wf.history.reason')}:</span> {r.reason}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
