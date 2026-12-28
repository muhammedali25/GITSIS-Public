// ============================================================================
//  BaselineDialogs.jsx — Baseline eylemlerinin pencereleri tek yerde: Baseline al, imza durumu /
//  imzala, belgeyi baseline'a döndür, zincir uyumu. Hem belge içi yan panel hem de tam sayfa
//  `useBaselineDialogs` ile aynı pencereleri kullanır.
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import Modal from '../common/Modal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { baselineName } from '../../utils/baselineLabels.js'
import { Button } from '../ui/index.js'
import { getDocBaseline } from '../../services/docBaselineService.js'
import { emitApiError, emitNotice } from '../../utils/notify.js'
import { invalidateSpecDocuments } from '../spec/useSpecResources.js'
import TakeBaselineDialog from './TakeBaselineDialog.jsx'
import RestoreDocumentDialog from './RestoreDocumentDialog.jsx'
import SignaturesPanel from './SignaturesPanel.jsx'
import BaselineConsistency from './BaselineConsistency.jsx'
import { baselineErrorText, baselineSignaturesReadOnly } from './baselineUtils.js'

/** İmza durumu penceresi: baseline ayrıntısını çeker; bekleyen imzam varsa (autoSign) imza istemi açar. */
export function SignatureStatusDialog({
  open,
  onClose,
  projectId,
  docId,
  baselineId,
  autoSign,
  onChanged,
}) {
  const { t } = useLang()
  const [state, setState] = useState({ loading: true, data: null, error: '' })
  const load = useCallback(async () => {
    try {
      setState({
        loading: false,
        data: await getDocBaseline(projectId, docId, baselineId, { text: 0 }),
        error: '',
      })
    } catch (e) {
      setState({ loading: false, data: null, error: baselineErrorText(e, t) })
    }
  }, [projectId, docId, baselineId, t])
  useEffect(() => {
    if (!open || !baselineId) return
    setState({ loading: true, data: null, error: '' })
    load()
  }, [open, baselineId, load])
  const b = state.data
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('bl.sig.dialogTitle')}
      subtitle={
        b ? `${baselineName(b.name, t)}${b.versionLabel ? ` · ${b.versionLabel}` : ''}` : ''
      }
      maxWidth="max-w-4xl"
      footer={
        <div className="flex justify-end">
          <Button onClick={onClose} data-testid="sigdlg-close">
            {t('common.close')}
          </Button>
        </div>
      }
    >
      {state.loading && (
        <p role="status" className="text-sm text-ui-text-3">
          {t('app.loading')}
        </p>
      )}
      {state.error && (
        <p role="alert" className="text-sm text-ui-err">
          {state.error}
        </p>
      )}
      {b && (
        <SignaturesPanel
          projectId={projectId}
          docId={docId}
          baseline={b}
          autoSign={autoSign}
          onChanged={(res) => {
            setState((s) => ({ ...s, data: { ...s.data, ...res } }))
            onChanged?.(res)
          }}
        />
      )}
    </Modal>
  )
}

export function useBaselineDialogs({
  projectId,
  doc,
  reload,
  onChanged,
  onAfterRestore,
  readOnly = false,
  qdmsBaselineId,
}) {
  const { t } = useLang()
  const [take, setTake] = useState(false)
  const [signFor, setSignFor] = useState(null) // { id, auto }
  const [restoreFor, setRestoreFor] = useState(null)
  const [consFor, setConsFor] = useState(null)

  const changed = useCallback(
    async (res) => {
      await reload?.()
      invalidateSpecDocuments(projectId)
      onChanged?.(res)
    },
    [reload, projectId, onChanged],
  )
  const onError = useCallback((e) => emitApiError(e, baselineErrorText(e, t)), [t])

  const dialogs = doc ? (
    <>
      <TakeBaselineDialog
        open={!readOnly && take}
        onClose={() => setTake(false)}
        projectId={projectId}
        doc={doc}
        onCreated={(res) => {
          changed(res)
        }}
      />
      <SignatureStatusDialog
        open={Boolean(signFor) && !baselineSignaturesReadOnly(readOnly, qdmsBaselineId, signFor.id)}
        onClose={() => setSignFor(null)}
        projectId={projectId}
        docId={doc.id}
        baselineId={signFor?.id}
        autoSign={Boolean(signFor?.auto)}
        onChanged={changed}
      />
      <RestoreDocumentDialog
        open={!readOnly && Boolean(restoreFor)}
        onClose={() => setRestoreFor(null)}
        projectId={projectId}
        docId={doc.id}
        baseline={restoreFor}
        onApplied={async (res) => {
          await changed(res)
          emitNotice('bl.restore.toast', 'success')
          onAfterRestore?.(res)
        }}
      />
      <Modal
        open={Boolean(consFor)}
        onClose={() => setConsFor(null)}
        title={t('bl.cons.title')}
        subtitle={
          consFor
            ? `${baselineName(consFor.name, t)}${consFor.versionLabel ? ` · ${consFor.versionLabel}` : ''}`
            : ''
        }
        maxWidth="max-w-3xl"
        footer={
          <div className="flex justify-end">
            <Button onClick={() => setConsFor(null)}>{t('common.close')}</Button>
          </div>
        }
      >
        {consFor && (
          <BaselineConsistency projectId={projectId} docId={doc.id} baselineId={consFor.id} />
        )}
      </Modal>
    </>
  ) : null

  return {
    dialogs,
    onError,
    openTake: () => setTake(true),
    openSign: (b, auto = false) => setSignFor({ id: b.id, auto }),
    openRestore: (b) => setRestoreFor(b),
    openConsistency: (b) => setConsFor(b),
  }
}
