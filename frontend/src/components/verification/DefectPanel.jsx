// ============================================================================
//  DefectPanel.jsx — Kusur ayrıntısı (16 §5, §11): durum düğmeleri akışa göre (`DEFECT_TRANSITIONS`);
//  `rejected` ve yeniden açma gerekçe penceresi, `resolved` çözüm alanı zorunlu; bağlar listesi +
//  "Gereksinim bağla" (açan koşumun bağı kaldırılamaz: 409 LINK_IMMUTABLE); Ekler sekmesi.
//  Güncelleme `expectedVersion` ile gider (409 VERSION_CONFLICT yeniden yükletir).
// ============================================================================
import { useEffect, useMemo, useState } from 'react'
import { windowTitle } from '../../utils/uiHeading.js'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { commandRecordLocation } from '../shell/actions/commandIntents.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button, Tabs, tabPanelProps } from '../ui/index.js'
import Modal from '../common/Modal.jsx'
import ReasonModal from '../common/ReasonModal.jsx'
import AttachmentsPanel from './AttachmentsPanel.jsx'
import ExternalLinksPanel from '../integrations/ExternalLinksPanel.jsx'
import DefectSuggestion from '../integrations/DefectSuggestion.jsx'
import useIntegrationBindings from '../../hooks/useIntegrationBindings.js'
import useItemIntegration from '../../hooks/useItemIntegration.js'
import * as vs from '../../services/verificationService.js'
import { errorText } from '../../utils/errors.js'
import { formatDateTime, recordLabel } from '../../utils/format.js'

const FIELD =
  'ui-focus w-full rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text'

export const SEVERITY_TONE = { critical: 'err', major: 'warn', minor: 'info', trivial: 'neutral' }
export const STATUS_TONE = {
  open: 'err',
  in_progress: 'warn',
  resolved: 'info',
  verified: 'ok',
  closed: 'neutral',
  rejected: 'neutral',
}

function TransitionDialog({ target, defect, onClose, onConfirm }) {
  const { t } = useLang()
  const [reason, setReason] = useState('')
  const [resolution, setResolution] = useState(defect?.resolution || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    setReason('')
    setResolution(defect?.resolution || '')
    setError('')
  }, [target, defect?.id, defect?.resolution])
  if (!target) return null
  const needReason = vs.defectNeedsReason(defect.status, target)
  const needResolution = vs.defectNeedsResolution(target)
  const ok =
    (!needReason || reason.trim().length >= 3) && (!needResolution || resolution.trim().length >= 3)
  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      await onConfirm({
        ...(needReason ? { reason: reason.trim() } : {}),
        ...(needResolution ? { resolution: resolution.trim() } : {}),
      })
    } catch (err) {
      setError(errorText(err, t, t('form.saveError')))
      setBusy(false)
    }
  }
  return (
    <Modal
      persistent
      open
      onClose={busy ? () => {} : onClose}
      title={t('s10.def.moveTitle', { to: t(`s10.def.status.${target}`) })}
      subtitle={`${defect.code} — ${defect.title}`}
      footer={
        <>
          <Button
            variant="primary"
            onClick={submit}
            loading={busy}
            disabled={!ok}
            data-testid="defect-move-confirm"
          >
            {t(`s10.def.to.${target}`)}
          </Button>
          <Button onClick={onClose} disabled={busy}>
            {t('form.cancel')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {needResolution && (
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ui-text-2">
              {t('s10.def.resolution')} *
            </span>
            <textarea
              rows={3}
              className={`${FIELD} p-2`}
              value={resolution}
              maxLength={4000}
              onChange={(e) => setResolution(e.target.value)}
              data-testid="defect-resolution"
            />
          </label>
        )}
        {needReason && (
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ui-text-2">
              {t('s10.def.reason')} *
            </span>
            <textarea
              rows={3}
              className={`${FIELD} p-2`}
              value={reason}
              maxLength={500}
              onChange={(e) => setReason(e.target.value)}
              data-testid="defect-reason"
            />
            <span className="text-[12px] text-ui-text-3">{t('s10.def.reasonHint')}</span>
          </label>
        )}
        {error && (
          <p
            role="alert"
            className="text-[13px] font-medium text-ui-err"
            data-testid="defect-move-error"
          >
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}

function LinkDialog({ open, onClose, onAdd, requirements, existing }) {
  const { t } = useLang()
  const [id, setId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (open) {
      setId('')
      setError('')
    }
  }, [open])
  const choices = requirements.filter((r) => !existing.has(r.id))
  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      await onAdd(id)
      onClose()
    } catch (err) {
      setError(errorText(err, t, t('form.saveError')))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      persistent
      open={open}
      onClose={busy ? () => {} : onClose}
      title={windowTitle(t('s10.def.linkReq'))}
      footer={
        <>
          <Button
            variant="primary"
            onClick={submit}
            loading={busy}
            disabled={!id}
            data-testid="defect-link-confirm"
          >
            {t('s10.def.linkReq')}
          </Button>
          <Button onClick={onClose} disabled={busy}>
            {t('form.cancel')}
          </Button>
        </>
      }
    >
      <div className="space-y-2">
        <select
          className={`${FIELD} h-8`}
          value={id}
          onChange={(e) => setId(e.target.value)}
          aria-label={t('s10.def.linkReq')}
          data-testid="defect-link-select"
        >
          <option value="">{t('s10.def.pickReq')}</option>
          {choices.map((r) => (
            <option key={r.id} value={r.id}>
              {r.text_id} — {recordLabel(r)}
            </option>
          ))}
        </select>
        <p className="text-[12px] text-ui-text-3">{t('s10.def.linkHint')}</p>
        {error && (
          <p
            role="alert"
            className="text-[13px] font-medium text-ui-err"
            data-testid="defect-link-error"
          >
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}

export default function DefectPanel({ defectId, canExecute, onChanged, onClose, onNavigate }) {
  const { t } = useLang()
  const { can, accessStatus, projectAccess } = useAuth()
  const { projectId, requirements, testCases, assignees } = useApp()
  const [state, setState] = useState({ loading: true, error: '', defect: null })
  const [tab, setTab] = useState('detail')
  const [move, setMove] = useState(null)
  const [linkOpen, setLinkOpen] = useState(false)
  const [unlink, setUnlink] = useState(null)
  const [notice, setNotice] = useState('')
  const [edit, setEdit] = useState(null) // { title, description, severity, assigneeId, externalRef }

  // Adım 11: dış bağlar yalnız projede dış sistem bağlaması varsa görünür.
  const ext = useIntegrationBindings(projectId)
  const integration = useItemIntegration(projectId, 'defect', defectId, { enabled: ext.enabled })

  const reqById = useMemo(() => new Map((requirements || []).map((r) => [r.id, r])), [requirements])
  const testById = useMemo(() => new Map((testCases || []).map((c) => [c.id, c])), [testCases])

  const load = async () => {
    try {
      const defect = await vs.getDefect(projectId, defectId)
      setState({ loading: false, error: '', defect })
      setEdit(null)
    } catch (err) {
      setState({ loading: false, error: errorText(err, t, t('s10.def.loadError')), defect: null })
    }
  }
  useEffect(() => {
    setState({ loading: true, error: '', defect: null })
    setTab('detail')
    setNotice('')
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, defectId])

  const { defect } = state
  if (state.loading) return <p className="p-3 text-sm text-ui-text-3">{t('app.loading')}</p>
  if (state.error)
    return (
      <p role="alert" className="p-3 text-sm text-ui-err" data-testid="defect-load-error">
        {state.error}
      </p>
    )
  if (!defect) return null

  const patch = async (body) => {
    try {
      await vs.updateDefect(projectId, defect.id, { ...body, expectedVersion: defect.version })
    } catch (err) {
      if (err?.code === 'VERSION_CONFLICT') {
        setNotice(t('form.versionConflict'))
        await load()
        return
      }
      throw err
    }
    setNotice('')
    await load()
    onChanged?.()
  }

  const dirty =
    edit &&
    (edit.title !== defect.title ||
      edit.description !== (defect.description || '') ||
      edit.severity !== defect.severity ||
      (edit.assigneeId || '') !== (defect.assigneeId || '') ||
      edit.externalRef !== (defect.externalRef || ''))
  const startEdit = () =>
    setEdit({
      title: defect.title,
      description: defect.description || '',
      severity: defect.severity,
      assigneeId: defect.assigneeId || '',
      externalRef: defect.externalRef || '',
    })
  const saveEdit = async () => {
    try {
      await patch({
        title: edit.title.trim(),
        description: edit.description,
        severity: edit.severity,
        assigneeId: edit.assigneeId || null,
        externalRef: edit.externalRef,
      })
    } catch (err) {
      setNotice(errorText(err, t, t('form.saveError')))
    }
  }

  const nextStates = vs.DEFECT_TRANSITIONS[defect.status] || []
  const existingReq = new Set(
    (defect.links || []).filter((l) => l.entityType === 'requirement').map((l) => l.entityId),
  )
  const linkedRecord = (link) => {
    if (accessStatus !== 'ready' || projectAccess?.projectId !== projectId || !link.entityId)
      return null
    // Only the opening run has a proven parent test in the existing defect response.
    const run = link.entityType === 'testrun'
    if (run && link.entityId !== defect.testRunId) return null
    const entityType = run ? 'testcase' : link.entityType
    const row =
      entityType === 'requirement'
        ? reqById.get(link.entityId)
        : entityType === 'testcase'
          ? testById.get(run ? defect.testCaseId : link.entityId)
          : null
    if (!row?.type || row.deletedAt || (row.projectId && row.projectId !== projectId)) return null
    const location = commandRecordLocation({ entityType, id: row.id, type: row.type })
    if (!location || location.page === 'unknown-item-type' || !can('read', location.page))
      return null
    const label = [row.text_id, recordLabel(row)].filter(Boolean).join(' — ')
    if (run) location.search += '&run=' + encodeURIComponent(link.entityId)
    return {
      ...location,
      label: run ? [t('s10.def.runLink'), row.text_id].filter(Boolean).join(' · ') : label,
    }
  }
  const assignee = (assignees || []).find((a) => a.id === defect.assigneeId)

  return (
    <div className="space-y-3" data-testid="defect-panel" data-status={defect.status}>
      <div className="flex flex-wrap items-center gap-2">
        <span
          className="rounded bg-ui-accent-soft px-1.5 py-0.5 font-mono text-xs font-bold text-ui-accent-soft-fg"
          data-testid="defect-code"
        >
          {defect.code}
        </span>
        <h2 className="min-w-0 flex-1 [overflow-wrap:anywhere] text-base font-bold text-ui-text">
          {defect.title}
        </h2>
        <Badge tone={SEVERITY_TONE[defect.severity]} data-testid="defect-sev-badge">
          {t(`s10.def.sev.${defect.severity}`)}
        </Badge>
        <Badge
          tone={STATUS_TONE[defect.status]}
          data-testid="defect-status-badge"
          data-status={defect.status}
        >
          {t(`s10.def.status.${defect.status}`)}
        </Badge>
        {onClose && (
          <Button size="sm" onClick={onClose} data-testid="defect-panel-close">
            {t('common.close')}
          </Button>
        )}
      </div>
      {canExecute && nextStates.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" data-testid="defect-transitions">
          <span className="text-xs font-semibold text-ui-text-3">{t('s10.def.moveTo')}</span>
          {nextStates.map((to) => (
            <Button key={to} size="sm" onClick={() => setMove(to)} data-testid={`defect-to-${to}`}>
              {t(`s10.def.to.${to}`)}
            </Button>
          ))}
        </div>
      )}
      {notice && (
        <p role="alert" className="text-[13px] font-medium text-ui-err" data-testid="defect-notice">
          {notice}
        </p>
      )}
      {ext.enabled && (
        <DefectSuggestion
          links={integration.links}
          defect={defect}
          bindings={ext.bindings}
          canExecute={canExecute}
          onApply={(to) => setMove(to)}
        />
      )}
      <Tabs
        idPrefix="defect"
        ariaLabel={t('s10.def.title')}
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'detail', label: t('s10.def.tabDetail') },
          { key: 'links', label: `${t('s10.def.tabLinks')} (${(defect.links || []).length})` },
          { key: 'att', label: t('s10.att.tab') },
          ...(ext.enabled ? [{ key: 'ext', label: t('int.item.tab') }] : []),
        ]}
      />
      <div {...tabPanelProps('defect', tab)}>
        {tab === 'detail' && (
          <div className="space-y-3" data-testid="defect-detail">
            {!edit ? (
              <>
                <p
                  className="whitespace-pre-wrap text-[13px] text-ui-text"
                  data-testid="defect-desc"
                >
                  {defect.description || '—'}
                </p>
                {defect.resolution && (
                  <p
                    className="rounded-md border border-ui-line bg-ui-surface-2 p-2 text-[13px]"
                    data-testid="defect-resolution-text"
                  >
                    <span className="font-semibold">{t('s10.def.resolution')}: </span>
                    {defect.resolution}
                  </p>
                )}
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-[12px] text-ui-text-2">
                  <dt className="font-semibold">{t('s10.def.assignee')}</dt>
                  <dd>{assignee?.name || '—'}</dd>
                  <dt className="font-semibold">{t('s10.def.externalRef')}</dt>
                  <dd>{defect.externalRef || '—'}</dd>
                  <dt className="font-semibold">{t('s10.def.createdBy')}</dt>
                  <dd>
                    {defect.createdByName || '—'} · {formatDateTime(defect.createdAt)}
                  </dd>
                  {defect.stepIndex != null && (
                    <>
                      <dt className="font-semibold">{t('s10.def.step')}</dt>
                      <dd>{defect.stepIndex + 1}</dd>
                    </>
                  )}
                  {defect.closedAt && (
                    <>
                      <dt className="font-semibold">{t('s10.def.closedAt')}</dt>
                      <dd>{formatDateTime(defect.closedAt)}</dd>
                    </>
                  )}
                </dl>
                {canExecute && (
                  <Button size="sm" onClick={startEdit} data-testid="defect-edit">
                    {t('s10.def.edit')}
                  </Button>
                )}
              </>
            ) : (
              <div className="space-y-2" data-testid="defect-edit-form">
                <input
                  className={`${FIELD} h-8`}
                  value={edit.title}
                  maxLength={200}
                  onChange={(e) => setEdit({ ...edit, title: e.target.value })}
                  aria-label={t('s10.def.fieldTitle')}
                  data-testid="defect-edit-title"
                />
                <textarea
                  rows={5}
                  className={`${FIELD} p-2`}
                  value={edit.description}
                  maxLength={8000}
                  onChange={(e) => setEdit({ ...edit, description: e.target.value })}
                  aria-label={t('s10.def.description')}
                />
                <div className="grid gap-2 sm:grid-cols-3">
                  <select
                    className={`${FIELD} h-8`}
                    value={edit.severity}
                    onChange={(e) => setEdit({ ...edit, severity: e.target.value })}
                    aria-label={t('s10.def.severity')}
                  >
                    {vs.DEFECT_SEVERITIES.map((s) => (
                      <option key={s} value={s}>
                        {t(`s10.def.sev.${s}`)}
                      </option>
                    ))}
                  </select>
                  <select
                    className={`${FIELD} h-8`}
                    value={edit.assigneeId}
                    onChange={(e) => setEdit({ ...edit, assigneeId: e.target.value })}
                    aria-label={t('s10.def.assignee')}
                  >
                    <option value="">{t('s10.def.noAssignee')}</option>
                    {(assignees || []).map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                  <input
                    className={`${FIELD} h-8`}
                    value={edit.externalRef}
                    maxLength={200}
                    onChange={(e) => setEdit({ ...edit, externalRef: e.target.value })}
                    placeholder={t('s10.def.externalRef')}
                    aria-label={t('s10.def.externalRef')}
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={!dirty || !edit.title.trim()}
                    onClick={saveEdit}
                    data-testid="defect-edit-save"
                  >
                    {t('s10.def.saveEdits')}
                  </Button>
                  <Button size="sm" onClick={() => setEdit(null)}>
                    {t('form.cancel')}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
        {tab === 'links' && (
          <div className="space-y-2" data-testid="defect-links">
            <ul className="space-y-1">
              {(defect.links || []).map((l) => {
                const target = linkedRecord(l)
                return (
                  <li
                    key={l.id}
                    data-testid="defect-link"
                    data-kind={l.kind}
                    className="flex flex-wrap items-center gap-2 rounded-md border border-ui-line bg-ui-surface px-3 py-1.5 text-[13px]"
                  >
                    <Badge tone={l.kind === 'reveals' ? 'warn' : 'info'}>
                      {t(`s10.def.kind.${l.kind}`)}
                    </Badge>
                    <span className="text-xs text-ui-text-3">
                      {t(`s10.def.entity.${l.entityType}`)}
                    </span>
                    {target && onNavigate ? (
                      <button
                        type="button"
                        className="ui-focus min-w-0 flex-1 rounded text-left font-semibold text-ui-accent-soft-fg underline underline-offset-2 [overflow-wrap:anywhere]"
                        disabled={Boolean(dirty)}
                        onClick={() => onNavigate(target.page, target.search)}
                      >
                        {target.label}
                      </button>
                    ) : (
                      <span className="min-w-0 flex-1 text-ui-text-2">
                        {target?.label || t('s10.def.linkUnavailable')}
                      </span>
                    )}
                    {canExecute && (
                      <Button
                        size="sm"
                        onClick={() => setUnlink(l)}
                        data-testid="defect-link-remove"
                      >
                        {t('s10.def.unlink')}
                      </Button>
                    )}
                  </li>
                )
              })}
              {(defect.links || []).length === 0 && (
                <li className="text-[13px] text-ui-text-3">{t('s10.def.noLinks')}</li>
              )}
            </ul>
            {canExecute && (
              <Button size="sm" onClick={() => setLinkOpen(true)} data-testid="defect-link-add">
                {t('s10.def.linkReq')}
              </Button>
            )}
          </div>
        )}
        {tab === 'ext' && ext.enabled && (
          <ExternalLinksPanel
            projectId={projectId}
            entityType="defect"
            entityId={defect.id}
            canWrite={canExecute}
            integration={integration}
          />
        )}
        {tab === 'att' && (
          <AttachmentsPanel
            entityType="defect"
            entityId={defect.id}
            canWrite={canExecute}
            itemLevel={defect.clearanceLevel}
          />
        )}
      </div>
      <TransitionDialog
        target={move}
        defect={defect}
        onClose={() => setMove(null)}
        onConfirm={async (extra) => {
          await patch({ status: move, ...extra })
          setMove(null)
        }}
      />
      <LinkDialog
        open={linkOpen}
        onClose={() => setLinkOpen(false)}
        requirements={requirements || []}
        existing={existingReq}
        onAdd={async (id) => {
          await vs.addDefectLink(projectId, defect.id, {
            entityType: 'requirement',
            entityId: id,
            kind: 'affects',
          })
          await load()
          onChanged?.()
        }}
      />
      <ReasonModal
        open={Boolean(unlink)}
        onClose={() => setUnlink(null)}
        onConfirm={async (reason) => {
          await vs.removeDefectLink(projectId, defect.id, unlink.id, reason)
          setUnlink(null)
          await load()
          onChanged?.()
        }}
        title={t('s10.def.unlinkTitle')}
        itemLabel={unlink ? linkedRecord(unlink)?.label || t('s10.def.linkUnavailable') : ''}
        hint={t('s10.def.unlinkHint')}
        confirmLabel={t('s10.def.unlink')}
      />
    </div>
  )
}
