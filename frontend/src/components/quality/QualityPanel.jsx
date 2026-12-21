// ============================================================================
//  QualityPanel.jsx — Öğe kalite sekmesi (14 §4–§5, §13.2): skor, EARS sınıfı, bulgular (ciddiyet,
//  öneri), muaf tutma (gerekçeli) / muafiyeti kaldırma, bayatsa yenile. Çözümleme hiçbir yazmayı
//  engellemez; muafiyet için öğenin bileşeninde yazma izni gerekir (sunucu uygular).
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import { Badge, Button } from '../ui/index.js'
import QualityGauge from './QualityGauge.jsx'
import QualityResolution from './QualityResolution.jsx'
import { savedResolution } from './qualityResolution.js'
import ReasonModal from '../common/ReasonModal.jsx'
import FindingList from './FindingList.jsx'
import AiSuggestPanel from './AiSuggestPanel.jsx'
import { useT } from '../rich/useT.js'
import {
  analyzeItem,
  getItemQuality,
  removeWaiver,
  waiveFinding,
} from '../../services/qualityService.js'
import { errorText } from '../../utils/errors.js'
import { clip, countBySeverity, formatScore, scoreTone, sortFindings } from './qualityUtils.js'
import { useExpertModule } from '../../hooks/useExpertModules.js'

export default function QualityPanel(props) {
  const { projectId, entityType, id } = props
  return <ItemQuality key={JSON.stringify([projectId, entityType, id])} {...props} />
}

function ItemQuality({
  projectId,
  entityType,
  id,
  version,
  canWrite = false,
  canAssist = false,
  row = null,
  currentHtml = '',
  onProposalCreated,
}) {
  const t = useT()
  // Yapay zekâ önerileri uzman modüldür (varsayılan kapalı).
  const aiOn = useExpertModule('ai', projectId)
  const [res, setRes] = useState(null)
  const sequence = useRef({ value: 0 })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [waive, setWaive] = useState(null) // bulgu
  const [unwaive, setUnwaive] = useState(null) // muafiyet
  const [closedIds, setClosedIds] = useState(() => new Set()) // az önce kapatılan bulgular (soluklaşır)

  const load = useCallback(
    async (force = false) => {
      const counter = sequence.current
      const mine = ++counter.value
      setBusy(true)
      setError('')
      try {
        const r = await (force ? analyzeItem : getItemQuality)(projectId, entityType, id)
        if (mine !== counter.value) return
        setRes((last) => r && { ...r, resolution: savedResolution(last, r) })
      } catch (e) {
        if (mine !== counter.value) return
        setError(errorText(e, t, t('qa.panel.error')))
      } finally {
        if (mine === counter.value) setBusy(false)
      }
    },
    [projectId, entityType, id, t],
  )

  // Öğe ya da sürümü değişince yeniden okunur (sunucu bayat sonucu kendisi yeniler).
  useEffect(() => {
    const counter = sequence.current
    load(false)
    return () => {
      counter.value++
    }
  }, [load, version])

  const findings = sortFindings(res?.findings || [])
  const open = findings.filter((f) => !f.waived)
  const counts = countBySeverity(findings)
  const inactive = (res?.waivers || []).filter((w) => !w.active)

  return (
    <div className="space-y-3" data-testid="quality-panel">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-bold text-ui-text">{t('qa.panel.title')}</h3>
        {res && res.score != null && <QualityGauge score={res.score} testId="quality-gauge" />}
        {res && (
          <Badge tone={scoreTone(res.score)} data-testid="quality-score">
            {t('qa.panel.score', { n: formatScore(res.score) })}
          </Badge>
        )}
        {res?.ears && (
          <Badge tone={res.ears.conforming ? 'ok' : 'warn'} data-testid="quality-ears">
            EARS: {t(`qa.ears.${res.ears.pattern}`)}
            {res.ears.conforming ? '' : ` · ${t('qa.ears.nonconforming')}`}
          </Badge>
        )}
        {res?.language && (
          <span className="text-xs text-ui-text-3">
            {t('qa.panel.language', { l: res.language })}
          </span>
        )}
        <span className="flex-1" />
        <Button size="sm" onClick={() => load(true)} loading={busy} data-testid="quality-refresh">
          {t('qa.panel.reanalyze')}
        </Button>
      </div>

      {res?.stale && (
        <p
          role="status"
          data-testid="quality-stale"
          className="rounded-md bg-ui-warn-bg px-3 py-2 text-[13px] text-ui-warn"
        >
          {t('qa.panel.stale', { a: res.analyzedVersion, v: res.itemVersion })}{' '}
          <button type="button" className="font-semibold underline" onClick={() => load(true)}>
            {t('qa.panel.refresh')}
          </button>
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-md bg-ui-err-bg px-3 py-2 text-[13px] text-ui-err">
          {error}
        </p>
      )}
      {res && (
        <p
          className="flex flex-wrap items-center gap-1 text-xs text-ui-text-3"
          data-testid="quality-counts"
        >
          {t('qa.panel.counts', {
            open: open.length,
            blocking: counts.blocking,
            major: counts.major,
            minor: counts.minor,
            info: counts.info,
          })}
          {!busy && !error && res.resolution && <QualityResolution change={res.resolution} />}
        </p>
      )}
      {res && findings.length === 0 && !error && (
        <p className="text-[13px] text-ui-ok" data-testid="quality-clean">
          ✓ {t('qa.panel.clean')}
        </p>
      )}
      {findings.length > 0 && (
        <div className="overflow-hidden rounded-lg border border-ui-line bg-ui-surface">
          <FindingList
            findings={findings}
            closedIds={closedIds}
            testId="quality-findings"
            actions={(f) =>
              canWrite && !f.advisory ? (
                f.waived ? (
                  <Button
                    size="sm"
                    onClick={() =>
                      setUnwaive(
                        (res.waivers || []).find((w) => w.id === f.waiverId) || {
                          id: f.waiverId,
                          excerpt: f.excerpt,
                        },
                      )
                    }
                    data-testid="unwaive"
                  >
                    {t('qa.waiver.remove')}
                  </Button>
                ) : (
                  <Button size="sm" onClick={() => setWaive(f)} data-testid="waive">
                    {t('qa.waiver.add')}
                  </Button>
                )
              ) : null
            }
          />
        </div>
      )}
      {inactive.length > 0 && (
        <section
          data-testid="quality-inactive-waivers"
          className="rounded-lg border border-dashed border-ui-line px-3 py-2"
        >
          <h4 className="text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
            {t('qa.waiver.inactive')}
          </h4>
          <ul className="mt-1 space-y-0.5 text-xs text-ui-text-2">
            {inactive.map((w) => (
              <li key={w.id}>
                <span className="font-mono">{w.ruleId}</span> · “{clip(w.excerpt, 50)}” · {w.reason}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-[11px] text-ui-text-3">{t('qa.waiver.inactiveHint')}</p>
        </section>
      )}

      {canAssist && aiOn && (
        <AiSuggestPanel
          projectId={projectId}
          entityType={entityType}
          id={id}
          version={version}
          row={row}
          currentHtml={currentHtml}
          findingIds={open
            .filter((f) => !f.advisory)
            .map((f) => f.id)
            .filter(Boolean)}
          onProposalCreated={onProposalCreated}
        />
      )}

      <ReasonModal
        open={Boolean(waive)}
        onClose={() => setWaive(null)}
        title={t('qa.waiver.title')}
        itemLabel={waive ? `${waive.ruleId} · “${clip(waive.excerpt, 50)}”` : ''}
        hint={t('qa.waiver.hint')}
        confirmLabel={t('qa.waiver.add')}
        tone="primary"
        onConfirm={async (reason) => {
          await waiveFinding(projectId, { entityType, entityId: id, findingId: waive.id, reason })
          setClosedIds((s) => new Set(s).add(waive.id))
          setWaive(null)
          await load(false)
        }}
      />
      <ReasonModal
        open={Boolean(unwaive)}
        onClose={() => setUnwaive(null)}
        title={t('qa.waiver.removeTitle')}
        itemLabel={unwaive?.excerpt ? `“${clip(unwaive.excerpt, 50)}”` : ''}
        hint={t('qa.waiver.removeHint')}
        confirmLabel={t('qa.waiver.remove')}
        tone="primary"
        onConfirm={async (reason) => {
          await removeWaiver(projectId, unwaive.id, reason)
          setUnwaive(null)
          await load(false)
        }}
      />
    </div>
  )
}
