import { useEffect, useState } from 'react'
import { getSpecDocument } from '../../../services/specDocumentsService.js'
import { Button } from '../../ui/index.js'
import { useLang } from '../../../context/LanguageContext.jsx'

export default function AppendTarget({ projectId, documentId, onChange, busy }) {
  const { t } = useLang()
  const [target, setTarget] = useState(null)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let live = true
    onChange(null)
    setTarget(null)
    getSpecDocument(projectId, documentId)
      .then(({ document: doc, nodes }) => {
        if (!live) return
        if (doc.id !== documentId || doc.narrativeLocked || !doc.updatedAt) {
          setTarget({ failed: true })
          return
        }
        const root = { documentId, updatedAt: doc.updatedAt }
        setTarget({
          root,
          code: doc.code,
          headings: nodes.filter((node) => node.kind === 'heading'),
        })
        onChange(root)
      })
      .catch(() => {
        if (live) setTarget({ failed: true })
      })
    return () => {
      live = false
    }
  }, [documentId, onChange, projectId, retry])

  if (!target) return <p role="status">{t('transfer.loading')}</p>
  if (target.failed)
    return (
      <div role="alert">
        {t('transfer.loadFailed')}{' '}
        <Button onClick={() => setRetry((n) => n + 1)}>{t('transfer.retry')}</Button>
      </div>
    )
  return (
    <>
      <p className="text-[13px] text-ui-text-2">{t('transfer.appendNote')}</p>
      <label className="block text-[13px] font-semibold text-ui-text">
        {t('transfer.place')} · {target.code}
        <select
          className="ui-focus mt-1 block h-9 w-full min-w-0 rounded-md border border-ui-field bg-ui-surface px-2"
          disabled={busy}
          onChange={(e) => {
            const parent = target.headings.find((node) => node.id === e.target.value)
            onChange(
              parent
                ? { ...target.root, parentNodeId: parent.id, parentVersion: parent.version }
                : target.root,
            )
          }}
        >
          <option value="">{t('transfer.end')}</option>
          {target.headings.map((node) => (
            <option key={node.id} value={node.id}>
              {node.number || node.clauseNo} {node.heading}
            </option>
          ))}
        </select>
      </label>
    </>
  )
}
