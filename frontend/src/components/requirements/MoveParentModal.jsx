import { useEffect, useMemo, useState } from 'react'
import Modal from '../common/Modal.jsx'
import ParentPicker, { parentLabel } from './ParentPicker.jsx'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useIsProjectLead } from '../../hooks/useIsProjectLead.js'
import useDataModel from '../../hooks/useDataModel.js'
import useCheckedLinkPairs from '../traceability/useCheckedLinkPairs.js'
import { parentTargets } from '../../utils/targetRules.js'
import { moveRequirement } from '../../services/dataService.js'
import { descendantIds, hierarchyErrorKey } from '../../utils/hierarchyOps.js'

export default function MoveParentModal({ open, onClose, requirement, onMoved }) {
  const { requirements, projectId, refresh, links } = useApp()
  const { t } = useLang()
  const isProjectLead = useIsProjectLead()
  const [parentId, setParentId] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const live = useMemo(
    () => requirements.find((r) => r.id === requirement?.id) || requirement,
    [requirements, requirement],
  )
  const { model } = useDataModel()
  const { current, retry } = useCheckedLinkPairs({
    open,
    projectId,
    subjectId: live?.id,
    model,
    links,
    rows: requirements,
  })
  const targets = useMemo(() => {
    if (!live) return { parentType: null, allowed: [], blocked: [], otherTypeCount: 0 }
    return parentTargets(requirements, {
      type: live.type,
      selfId: live.id,
      descendants: descendantIds(requirements, live.id),
      isLead: Boolean(isProjectLead),
    })
  }, [requirements, live, isProjectLead])
  const parentIds = new Set()
  for (const pair of current?.pairs || []) {
    if (pair.sourceId !== live?.id) continue
    for (const link of pair.allowed || []) {
      if (link.type === 'Satisfies' && link.fromId === pair.targetId && link.toId === live.id)
        parentIds.add(link.fromId)
    }
  }
  const candidates = targets.allowed.filter((r) => parentIds.has(r.id))
  const selected = candidates.some((r) => r.id === parentId)

  useEffect(() => {
    if (!open) return
    setError('')
    setBusy(false)
    setParentId(null)
  }, [open, requirement?.id])

  const submit = async () => {
    if (!selected || busy) return
    setBusy(true)
    setError('')
    try {
      await moveRequirement(projectId, live.id, parentId)
      await refresh?.()
      onMoved?.(parentId)
      onClose()
    } catch (err) {
      const key = hierarchyErrorKey(err.code)
      setError(key ? t(key) : err.message || t('form.saveError'))
      setBusy(false)
    }
  }

  return (
    <Modal
      persistent
      open={open}
      onClose={onClose}
      title={t('move.title')}
      subtitle={live ? parentLabel(live) : undefined}
      footer={
        <>
          <button
            type="button"
            onClick={submit}
            disabled={busy || !selected}
            data-testid="move-confirm"
            className="btn-primary disabled:opacity-60"
          >
            {busy ? t('form.saving') : t('move.confirm')}
          </button>
          <button type="button" onClick={onClose} className="btn-secondary">
            {t('form.cancel')}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        {error && (
          <div
            role="alert"
            data-testid="move-error"
            className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950/30 dark:text-rose-300"
          >
            {error}
          </div>
        )}
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {current?.error ? (
            <button type="button" onClick={retry}>
              {t('linkadd.checkFailed')} {t('linkadd.retry')}
            </button>
          ) : (
            t(!current ? 'app.loading' : candidates.length ? 'linkadd.direct' : 'linkadd.noTarget')
          )}
        </p>
        <ParentPicker
          value={parentId}
          onChange={setParentId}
          candidates={candidates}
          allowNone={false}
          disabled={!candidates.length || busy}
        />
      </div>
    </Modal>
  )
}
