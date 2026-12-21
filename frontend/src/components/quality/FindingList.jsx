// ============================================================================
//  FindingList.jsx — Kalite bulgusu satırları (düzenleyici ipucu listesi ve öğe paneli ortak).
//  Her satır: ciddiyet, kural adı, ileti, işaretli parça, öneri; `actions(f)` ile satır eylemleri.
// ============================================================================
import SeverityBadge from './SeverityBadge.jsx'
import AcceptanceBars from './AcceptanceBars.jsx'
import { clip, ruleKey } from './qualityUtils.js'
import { useT } from '../rich/useT.js'
import { getUiLang } from '../../utils/uiLang.js'
import '../../styles/motion-trace.css'

export default function FindingList({
  findings,
  onSelect,
  actions,
  testId = 'finding-list',
  dense,
  closedIds,
}) {
  const t = useT()
  const lang = getUiLang()
  if (!findings?.length) return null
  return (
    <ul className="divide-y divide-ui-line" data-testid={testId}>
      {findings.map((f, i) => (
        <li
          key={f.id || `${f.spanKey || f.ruleId}-${f.start}-${i}`}
          data-testid="finding-row"
          data-rule={f.ruleId}
          data-waived={f.waived ? 'true' : 'false'}
          className={`tm-glow-hover flex flex-wrap items-start gap-x-2 gap-y-1 ${dense ? 'px-2 py-1.5' : 'px-3 py-2'} text-[13px] ${f.waived ? 'opacity-70' : ''} ${f.waived && closedIds?.has(f.id) ? 'qv-row-closed' : ''}`}
        >
          <SeverityBadge severity={f.severity} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2">
              <span className="font-mono text-[11px] font-bold text-ui-text-3" title={f.ruleId}>
                {t(ruleKey(f.ruleId)) === ruleKey(f.ruleId) ? f.ruleId : t(ruleKey(f.ruleId))}
              </span>
              {f.excerpt ? (
                onSelect ? (
                  <button
                    type="button"
                    onClick={() => onSelect(f)}
                    data-testid="finding-excerpt"
                    className="ui-focus max-w-full truncate rounded bg-ui-surface-3 px-1.5 font-mono text-[12px] text-ui-text hover:bg-ui-accent-soft"
                    title={t('qa.finding.locate')}
                  >
                    {clip(f.excerpt, 60)}
                  </button>
                ) : (
                  <code className="max-w-full truncate rounded bg-ui-surface-3 px-1.5 text-[12px]">
                    {clip(f.excerpt, 60)}
                  </code>
                )
              ) : null}
              {f.waived && (
                <span className="text-[11px] font-semibold text-ui-ok">
                  {t('qa.finding.waived')}
                </span>
              )}
            </div>
            <p className="text-ui-text">{f.messages?.[lang] ?? f.message}</p>
            {f.ruleId === 'QA-TEST-CRITERIA' && <AcceptanceBars finding={f} lang={lang} animate />}
            {f.suggestion && (
              <p className="text-xs text-ui-text-2">
                <span className="font-semibold">{t('qa.finding.suggestion')}:</span>{' '}
                {f.suggestions?.[lang] ?? f.suggestion}
              </p>
            )}
          </div>
          {actions && <div className="flex shrink-0 gap-1">{actions(f)}</div>}
        </li>
      ))}
    </ul>
  )
}
