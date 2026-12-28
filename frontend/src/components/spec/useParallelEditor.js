import { useMemo } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { useApp } from '../../context/AppContext.jsx'
import useItemWorkflow from '../../hooks/useItemWorkflow.js'
import { componentKeyOf } from '../../utils/permissions.js'
import { narrativeLockedOf } from '../../utils/docStatus.js'
import useQdmsWorkflow, { qdmsPolicy } from '../qdms/useQdmsWorkflow.js'

// The full document editor acquires the lock and rechecks editability on entry.
// These are only the actions offered on the reading surface.
export default function useParallelEditor({ doc, nodes, parkedDirty }) {
  const { currentUser, can } = useAuth()
  const { projectId } = useApp()
  const wf = useItemWorkflow('document', doc.id, [doc.version])
  const process = useQdmsWorkflow(projectId, doc.id, currentUser?.id, false)
  const status = qdmsPolicy(
    doc.rights?.qdmsManaged && !process.data?.managed
      ? { managed: true, rights: {} }
      : process.data,
    currentUser?.id,
    doc.ownerId,
  )
  const owner = Boolean(currentUser?.id && currentUser.id === doc.ownerId)
  const editable =
    owner &&
    !parkedDirty &&
    !status.locked &&
    !doc.approvalCompletedAt &&
    doc.rights?.canEditContent !== false &&
    !wf.error &&
    !wf.loading &&
    !wf.data?.editBlocked
  const narrativeLocked = useMemo(
    () =>
      narrativeLockedOf(doc, {
        workflowKnown: Boolean(wf.data),
        hasWorkflow: Boolean(wf.data?.workflow),
        rows: nodes
          .filter((n) => n.kind === 'requirement' || n.kind === 'testItem')
          .map((n) => n.requirement || n.testCase),
      }),
    [doc, nodes, wf.data],
  )
  const canEditNode = (node) => {
    if (
      !editable ||
      !node ||
      node.pendingChange ||
      node.requirement?.locked ||
      node.testCase?.locked
    )
      return false
    if (node.kind === 'requirement') return Boolean(node.requirement)
    if (node.kind === 'testItem') return Boolean(node.testCase)
    return !narrativeLocked && ['text', 'heading', 'clause'].includes(node.kind)
  }
  const canDiscuss = (node) => {
    if (!status.classic || parkedDirty || !node) return false
    const row = node.requirement || node.testCase
    const component = row
      ? componentKeyOf(node.requirement ? 'requirement' : 'test', row.type)
      : null
    return can('read', component) && (owner || can('review', component) || can('write', component))
  }
  return { owner, canDiscuss, canEditNode, managed: status.managed }
}
