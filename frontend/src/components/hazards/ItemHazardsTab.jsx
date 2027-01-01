// ============================================================================
//  ItemHazardsTab.jsx — Gereksinim / test ayrıntı panelinde "Tehlikeler" sekmesi (17 §12.6; yalnız modül açıkken):
//  `GET /hazards?requirementId=<id>` ile bağlı tehlikeler (kod, başlık, durum, kalıntı risk, bağ türü); "Tehlikeye bağla"
//  (açık tehlike seç, önlem / ilgili) ve bağı kaldırma (gerekçeli). Testte yalnız "ilgili" bağ kurulur. Yazma:
//  `permissions.canManage` (sunucu esas).
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import useHazardModule from '../../hooks/useHazardModule.js'
import useReadAccessScope from '../../hooks/useReadAccessScope.js'
import { Button, Select } from '../ui/index.js'
import ReasonModal from '../common/ReasonModal.jsx'
import { HazardStatusBadge, RiskChip } from './hazardBadges.jsx'
import { hazardErrorText } from './hazardErrors.js'
import * as hs from '../../services/hazardService.js'
import { HAZARD_LOCKED_STATUSES } from '../../services/hazardService.js'

function ItemHazards({ projectId, entityType, entityId, onOpenHazard, actorId }) {
  const { t } = useLang()
  const { canManage, settings } = useHazardModule()
  const [state, setState] = useState({ loading: true, rows: [], error: '' })
  const [pick, setPick] = useState(false)
  const [options, setOptions] = useState([])
  const [hazardId, setHazardId] = useState('')
  const [kind, setKind] = useState(entityType === 'testcase' ? 'related' : 'mitigation')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [remove, setRemove] = useState(null)
  const [refresh, setRefresh] = useState(0)
  const scopedOperations = useRef(null)

  useEffect(() => {
    const controller = new AbortController()
    scopedOperations.current = { expectedActorId: actorId, signal: controller.signal }
    return () => controller.abort()
  }, [actorId])

  const reload = useCallback(() => setRefresh((n) => n + 1), [])
  useEffect(() => {
    const controller = new AbortController()
    const target =
      entityType === 'testcase' ? { testCaseId: entityId } : { requirementId: entityId }
    hs.listHazards(projectId, target, { expectedActorId: actorId, signal: controller.signal }).then(
      (response) => {
        if (!controller.signal.aborted)
          setState({ loading: false, rows: response?.data || [], error: '' })
      },
      (err) => {
        if (!controller.signal.aborted)
          setState({ loading: false, rows: [], error: hazardErrorText(err, t, t('hz.loadError')) })
      },
    )
    return () => controller.abort()
  }, [projectId, entityType, entityId, actorId, refresh, t])

  const linkedIds = new Set(
    state.rows
      .filter((hazard) => hazard.matchingLinks?.some((link) => link.kind === kind))
      .map((hazard) => hazard.id),
  )

  const openPicker = async () => {
    const scope = scopedOperations.current
    setPick(true)
    setError('')
    try {
      const r = await hs.listHazards(projectId, { status: 'open' }, scope)
      if (scope.signal.aborted) return
      setOptions(
        (r?.data || []).filter((hazard) => !HAZARD_LOCKED_STATUSES.includes(hazard.status)),
      )
    } catch (err) {
      if (!scope.signal.aborted) setError(hazardErrorText(err, t, t('hz.loadError')))
    }
  }
  const link = async () => {
    const scope = scopedOperations.current
    setBusy(true)
    setError('')
    try {
      await hs.addLink(projectId, hazardId, { entityType, entityId, kind }, scope)
      if (scope.signal.aborted) return
      setPick(false)
      setHazardId('')
      reload()
    } catch (err) {
      if (!scope.signal.aborted) setError(hazardErrorText(err, t, t('form.saveError')))
    } finally {
      if (!scope.signal.aborted) setBusy(false)
    }
  }

  return (
    <div className="space-y-3" data-testid="item-hazards">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] text-ui-text-2">{t('hz.item.desc')}</p>
        {canManage && !pick && (
          <Button size="sm" variant="primary" onClick={openPicker} data-testid="item-hazard-add">
            {t('hz.item.add')}
          </Button>
        )}
      </div>
      {pick && (
        <div
          className="space-y-2 rounded-lg border border-ui-line p-3"
          data-testid="item-hazard-picker"
        >
          <Select
            value={hazardId}
            onChange={(e) => setHazardId(e.target.value)}
            aria-label={t('hz.item.pick')}
            data-testid="item-hazard-select"
          >
            <option value="">{t('hz.item.pick')}</option>
            {options
              .filter((h) => !linkedIds.has(h.id))
              .map((h) => (
                <option key={h.id} value={h.id}>
                  {h.code} — {h.title}
                </option>
              ))}
          </Select>
          {entityType === 'requirement' && (
            <Select
              value={kind}
              onChange={(e) => {
                setKind(e.target.value)
                setHazardId('')
              }}
              aria-label={t('hz.link.kind')}
              data-testid="item-hazard-kind"
            >
              {hs.LINK_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`hz.link.kind.${k}`)}
                </option>
              ))}
            </Select>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              onClick={link}
              disabled={!hazardId}
              loading={busy}
              data-testid="item-hazard-link"
            >
              {t('hz.link.confirm')}
            </Button>
            <Button onClick={() => setPick(false)} disabled={busy}>
              {t('form.cancel')}
            </Button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-[13px] text-ui-err" data-testid="item-hazard-error">
          {error}
        </p>
      )}
      {state.loading ? (
        <p className="text-[13px] text-ui-text-3">{t('app.loading')}</p>
      ) : state.error ? (
        <p role="alert" className="text-[13px] text-ui-err">
          {state.error}
        </p>
      ) : state.rows.length === 0 ? (
        <p className="text-[13px] text-ui-text-3" data-testid="item-hazards-empty">
          {t('hz.item.empty')}
        </p>
      ) : (
        <ul
          className="divide-y divide-ui-line rounded-md border border-ui-line"
          data-testid="item-hazard-list"
        >
          {state.rows.map((h) => (
            <li
              key={h.id}
              className="flex flex-wrap items-center gap-2 px-3 py-1.5 text-[13px]"
              data-testid="item-hazard-row"
            >
              <button
                type="button"
                className="ui-focus font-mono text-xs font-bold text-ui-accent-soft-fg hover:underline"
                onClick={() => onOpenHazard?.(h.id)}
              >
                {h.code}
              </button>
              <span
                className="min-w-0 flex-1 [overflow-wrap:anywhere] text-ui-text"
                title={h.title}
              >
                {h.title}
              </span>
              <HazardStatusBadge status={h.status} />
              <RiskChip risk={h.residual} settings={settings} />
              {(h.matchingLinks || []).map((link) => (
                <span
                  key={link.id}
                  className="inline-flex items-center gap-1 text-[11px] text-ui-text-3"
                >
                  {t(`hz.link.kind.${link.kind}`)}
                  {canManage && !h.locked && (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={t('hz.item.removeKind', {
                        kind: t(`hz.link.kind.${link.kind}`),
                        code: h.code,
                      })}
                      onClick={() => setRemove({ hazardId: h.id, linkId: link.id, code: h.code })}
                      data-testid="item-hazard-remove"
                    >
                      {t('hz.link.remove')}
                    </Button>
                  )}
                </span>
              ))}
            </li>
          ))}
        </ul>
      )}
      <ReasonModal
        open={Boolean(remove)}
        onClose={() => setRemove(null)}
        onConfirm={async (reason) => {
          const scope = scopedOperations.current
          await hs.removeLink(projectId, remove.hazardId, remove.linkId, reason, scope)
          if (scope.signal.aborted) return
          setRemove(null)
          reload()
        }}
        title={t('hz.link.removeTitle')}
        itemLabel={remove?.code || ''}
        warning={t('hz.link.removeWarn')}
        confirmLabel={t('hz.link.remove')}
      />
    </div>
  )
}

export default function ItemHazardsTab(props) {
  const { currentUser } = useAuth()
  const scope = useReadAccessScope(props.projectId)
  if (!scope.enabled) return null
  return (
    <ItemHazards
      key={JSON.stringify([scope.key, props.entityType, props.entityId])}
      {...props}
      actorId={currentUser.id}
    />
  )
}
