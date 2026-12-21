import { useEffect, useMemo, useState } from 'react'
import useDataModel from '../../hooks/useDataModel.js'
import Modal from '../common/Modal.jsx'
import { Button, Input, Select } from '../ui/index.js'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useSpecDocuments } from '../spec/useSpecResources.js'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { pickTestDocument } from '../../utils/testTarget.js'
import { IconFlask } from '../common/Icons.jsx'
import { getSpecDocument } from '../../services/specDocumentsService.js'
import { createVerifyingTest } from '../../services/tableService.js'
import { testMethodOfPlanned } from '../../utils/duplicate.js'
import { plannedMethodsLabel } from '../../utils/plannedMethods.js'
import { VERIFICATION_METHODS, verificationMethodLabel } from '../../utils/testVerification.js'
import { errorText } from '../../utils/errors.js'
import { stripHtml } from '../../utils/format.js'
import useDirectDocumentLinks, { canReceiveItem } from '../spec/useDirectDocumentLinks.js'
import { directChildIds, insertTypesFor } from '../spec/documentModel.js'

export default function VerifyingTestDialog({
  open,
  onClose,
  requirement,
  onDone,
  // Bilinmiyorsa gereksinimin belgesi kayıt üzerinden okunur.
  sourceDocument = null,
  // (test, düğüm | null): verilirse sonuç ekranında "Testi aç" çıkar.
  onOpenTest,
}) {
  const { t, lang } = useLang()
  const { projectId, refresh } = useApp()
  const {
    documents,
    loading: documentsLoading,
    error: documentsError,
  } = useSpecDocuments(projectId, open)
  const { can, currentUser, isProjectLead } = useSafeAuth()
  const { model } = useDataModel()
  const testType = model.authoringType('test', can)
  const locked = requirement?.locked && !isProjectLead
  const canPlace = Boolean(
    testType &&
    can('manage_documents') &&
    can('read', 'req-system') &&
    can('link_verifies', 'test-system') &&
    requirement &&
    !locked &&
    model.verifyingTestTypes(requirement.type).includes(testType),
  )
  const map = useDirectDocumentLinks({
    open: open && canPlace,
    projectId,
    sourceId: sourceDocument?.id,
    requirementId: requirement?.id,
    actorId: currentUser?.id,
  })
  const [title, setTitle] = useState('')
  const [method, setMethod] = useState('Test')
  const [docChoice, setDocChoice] = useState(null)
  const targets = useMemo(() => {
    if (documentsLoading || documentsError || !map.sourceId) return []
    const ids = directChildIds(map.links, map.sourceId, 'test')
    return (documents || []).filter(
      (d) =>
        ids.has(d.id) &&
        d.type?.role !== 'report' &&
        canReceiveItem(d, map.blockedDocs) &&
        insertTypesFor(d.type, 'test', { model, can }).length,
    )
  }, [
    documents,
    documentsLoading,
    documentsError,
    map.links,
    map.sourceId,
    map.blockedDocs,
    model,
    can,
  ])
  const loading = documentsLoading || map.loading
  const docId =
    !canPlace || loading
      ? ''
      : targets.some((d) => d.id === docChoice)
        ? docChoice
        : pickTestDocument(targets)
  const [sections, setSections] = useState([])
  const [sectionId, setSectionId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [created, setCreated] = useState(null)

  useEffect(() => {
    if (!open || !requirement) return
    const base = requirement.title || stripHtml(requirement.description || '').slice(0, 120)
    setTitle(base ? t('tbl2.vt.titlePrefill', { title: base }) : '')
    setMethod(testMethodOfPlanned(requirement.plannedVerificationMethod))
    setDocChoice(null)
    setSections([])
    setSectionId('')
    setError('')
    setCreated(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, requirement?.id])

  // Belge seçilince bölümleri (başlık düğümleri) yükle.
  useEffect(() => {
    let live = true
    setSections([])
    setSectionId('')
    if (!docId) return undefined
    getSpecDocument(projectId, docId)
      .then((d) => {
        if (live) setSections((d.nodes || []).filter((n) => n.kind === 'heading'))
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [docId, projectId])

  if (!open || !requirement) return null

  const submit = async () => {
    if (!docId || !canPlace || busy) return
    setBusy(true)
    setError('')
    try {
      const out = await createVerifyingTest(projectId, requirement.id, {
        title: title.trim(),
        verificationMethod: method,
        type: testType,
        documentId: docId,
        ...(sectionId ? { parentNodeId: sectionId } : {}),
      })
      setCreated(out)
      await refresh?.()
      onDone?.(out)
    } catch (e) {
      setError(errorText(e, t, t('form.saveError')))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      persistent
      open={open}
      onClose={onClose}
      title={t('tbl2.vt.title')}
      subtitle={`${requirement.text_id} — ${requirement.title || ''}`}
      maxWidth="max-w-lg"
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button onClick={onClose} data-testid="vt-close">
            {created ? t('tbl2.close') : t('tbl2.cancel')}
          </Button>
          {created && onOpenTest && (
            <Button
              variant="primary"
              // Proje verisi yenilenirken açılmaz: yeni kayıt henüz listede olmayabilir.
              disabled={busy}
              onClick={() => {
                onClose()
                onOpenTest(created.test, created.node)
              }}
              data-testid="vt-open"
            >
              <IconFlask size={14} />
              {t('tf.open')}
            </Button>
          )}
          {!created && (
            <Button
              variant="primary"
              onClick={submit}
              loading={busy}
              disabled={!docId || !canPlace}
              data-testid="vt-submit"
            >
              {t('tbl2.vt.submit')}
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-3" data-testid="verifying-test-dialog">
        {error && (
          <div
            role="alert"
            className="rounded-md border border-ui-err/40 bg-ui-err-bg px-3 py-2 text-sm text-ui-err"
          >
            {error}
          </div>
        )}
        {created ? (
          <p className="text-sm text-ui-text" data-testid="vt-done">
            {t('tbl2.vt.done', { code: created.test.text_id, req: requirement.text_id })}
            {created.node ? ` ${t('tbl2.vt.doneNode')}` : ''}
          </p>
        ) : (
          <>
            <div>
              <label htmlFor="vt-title" className="mb-1 block text-xs font-semibold text-ui-text-2">
                {t('tbl2.vt.name')}
              </label>
              <Input
                id="vt-title"
                value={title}
                maxLength={500}
                onChange={(e) => setTitle(e.target.value)}
                data-testid="vt-title"
              />
            </div>
            {canPlace ? (
              <div>
                <label htmlFor="vt-doc" className="mb-1 block text-xs font-semibold text-ui-text-2">
                  {t('tbl2.vt.doc')}
                </label>
                <Select
                  id="vt-doc"
                  required
                  disabled={busy || !docId}
                  value={docId}
                  onChange={(e) => setDocChoice(e.target.value)}
                  data-testid="vt-doc"
                >
                  {targets.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.title}
                    </option>
                  ))}
                </Select>
                {!docId && (
                  <p className="mt-1 text-xs text-ui-text-3" role="status">
                    {t(
                      loading
                        ? 'app.loading'
                        : map.error || documentsError
                          ? 'linkadd.checkFailed'
                          : 'linkadd.noTarget',
                    )}
                  </p>
                )}
              </div>
            ) : (
              <p className="text-xs text-ui-text-3" data-testid="vt-no-doc-right">
                {t(locked ? 'linkadd.subjectLocked' : 'tf.noDocRight')}
              </p>
            )}
            <details data-testid="vt-more">
              <summary className="ui-focus cursor-pointer rounded-sm text-xs font-semibold text-ui-text-2">
                {t('tf.more')}
              </summary>
              <div className="mt-2 space-y-3">
                <p className="text-xs text-ui-text-3">{t('linkadd.direct')}</p>
                <div>
                  <label
                    htmlFor="vt-method"
                    className="mb-1 block text-xs font-semibold text-ui-text-2"
                  >
                    {t('tbl2.f.verificationMethod')}
                  </label>
                  <Select
                    id="vt-method"
                    value={method}
                    onChange={(e) => setMethod(e.target.value)}
                    data-testid="vt-method"
                  >
                    {VERIFICATION_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {verificationMethodLabel(m, t)}
                      </option>
                    ))}
                  </Select>
                  {requirement.plannedVerificationMethod && (
                    <p className="mt-1 text-xs text-ui-text-3">
                      {t('tbl2.vt.methodHint', {
                        m: plannedMethodsLabel(requirement.plannedVerificationMethod, lang),
                      })}
                    </p>
                  )}
                </div>
                {canPlace && (
                  <div>
                    <label
                      htmlFor="vt-section"
                      className="mb-1 block text-xs font-semibold text-ui-text-2"
                    >
                      {t('tbl2.vt.section')}
                    </label>
                    <Select
                      id="vt-section"
                      value={sectionId}
                      onChange={(e) => setSectionId(e.target.value)}
                      disabled={!docId}
                      data-testid="vt-section"
                    >
                      <option value="">{t('tbl2.vt.sectionEnd')}</option>
                      {sections.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.number} {s.heading}
                        </option>
                      ))}
                    </Select>
                  </div>
                )}
              </div>
            </details>
          </>
        )}
      </div>
    </Modal>
  )
}
