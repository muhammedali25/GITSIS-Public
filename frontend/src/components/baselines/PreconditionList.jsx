// ============================================================================
//  PreconditionList.jsx — Baseline ön koşul uyarıları onay listesi (onaysız madde, açık engelleyici
//  bulgu, şüpheli bağ). `blocking` uyarılar (politika açık) hata biçimindedir; bağlantılar ilgili
//  öğeye / bulguya / şüpheli bağlar sayfasına gider. Liste en çok 200 satırdır (count toplamdır).
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import BlLink, { findingHref, itemHref, suspectHref } from './BlLink.jsx'
import { linkTypeLabel, valueLabel } from '../../utils/valueLabels.js'

const SHOW = 8

function Warning({ w, projectId, docId, t }) {
  const blocking = Boolean(w.blocking)
  const rows =
    w.code === 'UNAPPROVED_ITEMS'
      ? w.items
      : w.code === 'OPEN_BLOCKING_FINDINGS' || w.code === 'QUALITY_FINDINGS'
        ? w.findings
        : w.links
  return (
    <li
      data-testid={`warning-${w.code}`}
      data-blocking={blocking ? 'true' : 'false'}
      className={`rounded-md border px-3 py-2 text-[13px] ${
        blocking
          ? 'border-ui-err/50 bg-ui-err-bg text-ui-text'
          : 'border-ui-warn/40 bg-ui-warn-bg text-ui-text'
      }`}
    >
      <p className="flex flex-wrap items-center gap-2 font-semibold">
        <span aria-hidden="true">{blocking ? '✕' : '!'}</span>
        <span>
          {w.code === 'QUALITY_FINDINGS'
            ? t('p6.warn.QUALITY_FINDINGS', { n: w.count })
            : t(`bl.warn.${w.code}`, { n: w.count })}
        </span>
        {blocking ? (
          <span className="rounded bg-ui-err px-1.5 text-[10px] font-bold uppercase text-white">
            {t('bl.warn.blocking')}
          </span>
        ) : (
          <span className="text-xs font-normal text-ui-text-3">{t('bl.warn.advisory')}</span>
        )}
      </p>
      {rows?.length > 0 && (
        <ul className="mt-1 space-y-0.5 pl-5 text-xs">
          {rows.slice(0, SHOW).map((r, i) => (
            <li
              key={`${r.entityId || r.findingId || r.linkId || ''}-${i}`}
              className="flex flex-wrap gap-2"
            >
              {w.code === 'UNAPPROVED_ITEMS' && (
                <>
                  <BlLink to={itemHref(projectId, docId, r.entityId)}>{r.code}</BlLink>
                  <span className="text-ui-text-3">
                    {valueLabel('approval', r.approvalStatus, t)}
                  </span>
                </>
              )}
              {w.code === 'OPEN_BLOCKING_FINDINGS' && (
                <>
                  <BlLink to={findingHref(projectId, r)}>{r.code}</BlLink>
                  <span className="text-ui-text-3">
                    {t(`review.severity.${r.severity}`)}
                    {r.status ? ` · ${t(`review.findingStatus.${r.status}`)}` : ''}
                  </span>
                </>
              )}
              {w.code === 'QUALITY_FINDINGS' && (
                <>
                  <BlLink to={itemHref(projectId, docId, r.entityId)}>{r.code}</BlLink>
                  <span className="text-ui-text-3">
                    {r.ruleId} · {t(`qa.sev.${r.severity}`)}
                    {r.excerpt ? ` · “${r.excerpt}”` : ''}
                  </span>
                </>
              )}
              {w.code === 'SUSPECT_LINKS' && (
                <BlLink to={suspectHref(projectId)}>
                  {r.fromCode} → {r.toCode} ({linkTypeLabel(r.type, t)})
                </BlLink>
              )}
            </li>
          ))}
          {w.count > Math.min(rows.length, SHOW) && (
            <li className="text-ui-text-3">
              {t('bl.warn.more', { n: w.count - Math.min(rows.length, SHOW) })}
            </li>
          )}
        </ul>
      )}
    </li>
  )
}

export default function PreconditionList({ warnings, projectId, docId }) {
  const { t } = useLang()
  if (!warnings?.length) {
    return (
      <p className="text-[13px] text-ui-ok" data-testid="warnings-none">
        ✓ {t('bl.warn.none')}
      </p>
    )
  }
  return (
    <ul className="space-y-1.5" data-testid="warnings-list" aria-label={t('bl.warn.title')}>
      {warnings.map((w) => (
        <Warning key={w.code} w={w} projectId={projectId} docId={docId} t={t} />
      ))}
    </ul>
  )
}
