// ============================================================================
//  ImpactSideways.jsx — Yanal etki bilgisi (12 §1 `sideways`): bildirilecek sahipler, etkilenen
//  baseline'lar (imzalı mı), açık gözden geçirme / öneri / bulgular ve ilgili değişiklik talepleri.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge } from '../ui/index.js'
import useHazardModule from '../../hooks/useHazardModule.js'
import { classView } from '../../utils/hazardUtils.js'
import { ClassBadge } from '../hazards/hazardBadges.jsx'

function Block({ id, title, count, children }) {
  if (!count) return null
  return (
    <section
      data-testid={`impact-side-${id}`}
      className="rounded-lg border border-ui-line bg-ui-surface px-3 py-2"
    >
      <h3 className="mb-1 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
        {title} <span className="tabular-nums">({count})</span>
      </h3>
      <ul className="space-y-0.5 text-[12px] text-ui-text-2">{children}</ul>
    </section>
  )
}

export default function ImpactSideways({ data }) {
  const { t } = useLang()
  const { settings } = useHazardModule()
  const s = data?.sideways
  if (!s) return null
  const owners = s.owners || []
  const baselines = s.baselines || []
  const campaigns = s.campaigns || []
  const proposals = s.proposals || []
  const findings = s.findings || []
  const crs = s.changeRequests || []
  // Adım 10 (İP-9.7, 17 §10): modül açıkken tehlikeler + görülemeyen tehlike sayısı.
  const hazards = s.hazards || []
  const hazardsHidden = s.hazardsRedacted || 0
  // Aşama 6 (14 §3): metin içi atıflar — iz bağı DEĞİL, yalnız bilgi (yürüyüşe girmez).
  const tr = s.textReferences || {}
  const trIn = tr.incoming || []
  const trOut = tr.outgoing || []
  const trExtra = (tr.redacted || 0) + (tr.unavailable || 0)
  if (
    !(
      owners.length +
      baselines.length +
      campaigns.length +
      proposals.length +
      findings.length +
      crs.length +
      hazards.length +
      hazardsHidden +
      trIn.length +
      trOut.length +
      trExtra
    )
  )
    return null
  return (
    <div
      data-testid="impact-sideways"
      className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3"
      aria-label={t('ie.side.title')}
    >
      <Block id="owners" title={t('ie.side.owners')} count={owners.length}>
        {owners.map((o) => (
          <li key={o.userId}>
            {o.name}{' '}
            <span className="text-ui-text-3">· {t('ie.side.items', { n: o.itemCount })}</span>
          </li>
        ))}
      </Block>
      <Block id="baselines" title={t('ie.side.baselines')} count={baselines.length}>
        {baselines.map((b) => (
          <li key={b.baselineId} className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono font-bold">{b.documentCode || b.name}</span>
            <span>
              {b.name}
              {b.versionLabel ? ` · ${b.versionLabel}` : ''}
            </span>
            <Badge tone={b.signed ? 'warn' : 'neutral'} glyph={b.signed ? '✎' : '○'}>
              {t(`ie.side.sig.${b.signatureStatus || 'unsigned'}`)}
            </Badge>
          </li>
        ))}
      </Block>
      <Block id="campaigns" title={t('ie.side.campaigns')} count={campaigns.length}>
        {campaigns.map((c) => (
          <li key={c.campaignId}>
            <span className="font-mono font-bold">{c.code}</span> {c.title}
          </li>
        ))}
      </Block>
      <Block id="proposals" title={t('ie.side.proposals')} count={proposals.length}>
        {proposals.map((p) => (
          <li key={p.id}>
            <span className="font-mono font-bold">{p.code}</span> · {p.proposerName}
          </li>
        ))}
      </Block>
      <Block id="findings" title={t('ie.side.findings')} count={findings.length}>
        {findings.map((f) => (
          <li key={f.id}>
            <span className="font-mono font-bold">{f.code}</span> ·{' '}
            {t(`review.severity.${f.severity}`)}
          </li>
        ))}
      </Block>
      <Block
        id="textReferences"
        title={t('p6.impact.textRefs')}
        count={trIn.length + trOut.length + (tr.redacted || 0) + (tr.unavailable || 0)}
      >
        {trIn.map((r) => (
          <li key={`in-${r.sourceType}-${r.id}-${r.originId || ''}`} data-testid="textref-incoming">
            <span className="font-mono font-bold">{r.code}</span> {r.title}{' '}
            <span className="text-ui-text-3">· {t('p6.impact.textRefs.in')}</span>
          </li>
        ))}
        {trOut.map((r) => (
          <li
            key={`out-${r.targetType}-${r.id}-${r.originId || ''}`}
            data-testid="textref-outgoing"
          >
            <span className="font-mono font-bold">{r.code}</span> {r.title}{' '}
            <span className="text-ui-text-3">· {t('p6.impact.textRefs.out')}</span>
          </li>
        ))}
        {(tr.redacted || 0) > 0 && (
          <li className="text-ui-text-3" data-testid="textref-redacted">
            {t('p6.impact.textRefs.redacted', { n: tr.redacted })}
          </li>
        )}
        {(tr.unavailable || 0) > 0 && (
          <li className="text-ui-text-3">
            {t('p6.impact.textRefs.unavailable', { n: tr.unavailable })}
          </li>
        )}
        <li className="text-[11px] text-ui-text-3">{t('p6.impact.textRefs.note')}</li>
      </Block>
      <Block
        id="hazards"
        title={t('hz.impact.side')}
        count={hazards.length + (hazardsHidden ? 1 : 0)}
      >
        {hazards.map((h) => (
          <li
            key={h.hazardId}
            className="flex flex-wrap items-center gap-1.5"
            data-testid="impact-hazard"
          >
            <span className="font-mono font-bold">{h.code}</span> {h.title}
            <span className="text-ui-text-3">· {t(`hz.status.${h.status}`)}</span>
            {h.residualRiskClass && (
              <ClassBadge
                classKey={h.residualRiskClass}
                settings={settings}
                label={classView(settings, h.residualRiskClass).label}
              />
            )}
          </li>
        ))}
        {hazardsHidden > 0 && (
          <li className="text-ui-text-3" data-testid="impact-hazards-redacted">
            <span aria-hidden="true">🔒 </span>
            {t('hz.impact.hidden', { n: hazardsHidden })}
          </li>
        )}
      </Block>
      <Block id="changeRequests" title={t('ie.side.changeRequests')} count={crs.length}>
        {crs.map((c) => (
          <li key={c.id}>
            <span className="font-mono font-bold">{c.code}</span> {c.title}
          </li>
        ))}
      </Block>
    </div>
  )
}
