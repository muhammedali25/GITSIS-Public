// ============================================================================
//  AttachmentsPanel.jsx — "Ekler" sekmesi (16 §6, §11): koşum, gereksinim, test ve kusur kayıtlarının
//  çoklu kanıt ekleri. Dosya önce Belge Kütüphanesine yüklenir (ya da kütüphaneden seçilir), sonra
//  `POST /attachments` ile kayda bağlanır. Koşum eki SİLİNEMEZ: yalnız bir kez "geçersiz işaretle"
//  (gerekçeli); geçersiz ek üstü çizili gösterilir. 409 ATTACHMENT_CLEARANCE dosya ve öğe seviyesini söyler.
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useApp } from '../../context/AppContext.jsx'
import { Badge, Button } from '../ui/index.js'
import FileField from '../common/FileField.jsx'
import ReasonModal from '../common/ReasonModal.jsx'
import * as vs from '../../services/verificationService.js'
import { downloadDocument, listDocuments, uploadDocument } from '../../services/dataService.js'
import { saveBlob } from '../../utils/download.js'
import { formatDateTime } from '../../utils/format.js'
import { formatBytes } from '../../utils/formatBytes.js'
import { libraryFile } from '../../utils/libraryFile.js'
import { clearanceDisplay } from '../../utils/clearance.js'
import { corruptText, isCorruptError, packageState } from '../../utils/corruptFile.js'
import SearchSelect from '../common/SearchSelect.jsx'

/** Hata cümlesi: ATTACHMENT_CLEARANCE seviyeleri söyler, diğerleri hata kodu eşlemesiyle gelir. */
export function attachmentErrorText(err, t, fileName) {
  if (fileName && isCorruptError(err)) return corruptText(t, fileName)
  if (err?.code === 'ATTACHMENT_CLEARANCE')
    return t('s10.att.err.ATTACHMENT_CLEARANCE', {
      doc: clearanceDisplay(err.data?.documentLevel, t),
      item: clearanceDisplay(err.data?.itemLevel, t),
    })
  if (err?.code === 'ATTACHMENT_EXISTS') return t('s10.att.err.ATTACHMENT_EXISTS')
  if (err?.code === 'ATTACHMENT_INVALIDATED') return t('s10.att.err.ATTACHMENT_INVALIDATED')
  if (err?.code === 'ATTACHMENT_IMMUTABLE') return t('s10.att.err.ATTACHMENT_IMMUTABLE')
  return err?.message || t('form.saveError')
}

/**
 * entityType: 'testrun' | 'requirement' | 'testcase' | 'defect'
 * canWrite: kayıtta yazma izni (koşumda `execute_test`); sunucu yine denetler.
 */
export default function AttachmentsPanel(props) {
  const { projectId } = useApp()
  return (
    <RecordAttachments
      key={JSON.stringify([projectId, props.entityType, props.entityId])}
      {...props}
      projectId={projectId}
    />
  )
}

function RecordAttachments({ projectId, entityType, entityId, canWrite = false, itemLevel }) {
  const { t, lang } = useLang()
  const [state, setState] = useState({ loading: true, error: '', rows: [] })
  const [library, setLibrary] = useState(null)
  const [pick, setPick] = useState('')
  const [summary, setSummary] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [target, setTarget] = useState(null) // { kind: 'invalidate' | 'delete', row }
  const [fileKey, setFileKey] = useState(0)
  const loadId = useRef(0)
  // Koşum eki kanıttır: silinemez, yalnız geçersiz kılınır.
  const immutable = entityType === 'testrun'

  const load = useCallback(async () => {
    const request = ++loadId.current
    setState((prev) => (prev.error ? { ...prev, loading: true, error: '' } : prev))
    try {
      const res = await vs.listAttachments(projectId, entityType, entityId)
      if (request !== loadId.current) return
      setState({ loading: false, error: '', rows: res?.data || [] })
    } catch (err) {
      if (request !== loadId.current) return
      setState({ loading: false, error: err || {}, rows: [] })
    }
  }, [projectId, entityType, entityId])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (!canWrite) return
    let alive = true
    listDocuments(projectId)
      .then((r) => alive && setLibrary(Array.isArray(r) ? r : r?.data || []))
      .catch(() => alive && setLibrary([]))
    return () => {
      alive = false
    }
  }, [projectId, canWrite])

  const attachedIds = useMemo(
    () => new Set(state.rows.filter((r) => !r.invalid).map((r) => r.documentId)),
    [state.rows],
  )
  const choices = (library || []).filter((d) => !attachedIds.has(d.id))
  // Seçerken görünen ad, eklendikten sonra da aynı kalır.
  const rows = state.rows.map((r) => {
    const file = library?.find((d) => d.id === r.documentId)
    return file ? { ...r, fileName: libraryFile(file, t).fileName } : r
  })

  const attach = async (documentId) => {
    await vs.createAttachment(projectId, {
      entityType,
      entityId,
      documentId,
      ...(summary.trim() ? { summary: summary.trim() } : {}),
    })
    setSummary('')
    setPick('')
    await load()
  }

  const onFile = async (e) => {
    const file = e.target.files?.[0]
    if (!file || busy) return
    setBusy(true)
    setError('')
    try {
      if ((await packageState(file)) === 'corrupt') {
        setError(corruptText(t, file.name))
        return
      }
      // Dosya öğeden daha gizli olamaz: bilinen öğe seviyesine kadar etiketlenir.
      const doc = await uploadDocument(projectId, file, summary.trim(), undefined, itemLevel)
      await attach(doc.id)
      const r = await listDocuments(projectId)
      setLibrary(Array.isArray(r) ? r : r?.data || [])
    } catch (err) {
      setError(attachmentErrorText(err, t, file.name))
    } finally {
      setBusy(false)
      // Reset the native selection and FileField's displayed metadata together.
      setFileKey((previous) => previous + 1)
    }
  }

  const onAttachPicked = async () => {
    if (!pick || busy) return
    setBusy(true)
    setError('')
    try {
      await attach(pick)
    } catch (err) {
      setError(attachmentErrorText(err, t))
    } finally {
      setBusy(false)
    }
  }

  const confirm = async (reason) => {
    try {
      if (target.kind === 'invalidate')
        await vs.invalidateAttachment(projectId, target.row.id, reason)
      else await vs.deleteAttachment(projectId, target.row.id, reason)
    } catch (err) {
      throw Object.assign(new Error(attachmentErrorText(err, t)), { code: err?.code })
    }
    setTarget(null)
    await load()
  }

  return (
    <div className="space-y-3" data-testid="attachments-panel" data-entity={entityType}>
      {canWrite && (
        <div
          className="space-y-2 rounded-lg border border-ui-line bg-ui-surface-2 p-3"
          data-testid="attachments-add"
        >
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ui-text-2">
              {t('s10.att.summary')}
            </span>
            <input
              className="ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text"
              value={summary}
              maxLength={300}
              onChange={(e) => setSummary(e.target.value)}
              data-testid="attachment-summary"
            />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <FileField
              key={fileKey}
              onChange={onFile}
              disabled={busy}
              testId="attachment-file"
              ariaLabel={t('s10.att.upload')}
            />
            <span className="text-xs text-ui-text-3">{t('s10.att.or')}</span>
            <SearchSelect
              className="ui-focus h-8 min-w-[12rem] max-w-xs rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text"
              value={pick}
              onChange={(e) => setPick(e.target.value)}
              aria-label={t('s10.att.fromLibrary')}
              data-testid="attachment-library"
            >
              <option value="">{t('s10.att.fromLibrary')}</option>
              {choices.map((d) => (
                <option key={d.id} value={d.id}>
                  {libraryFile(d, t).fileName} ({formatBytes(d.size, lang)})
                </option>
              ))}
            </SearchSelect>
            <Button
              size="sm"
              variant="primary"
              disabled={!pick || busy}
              loading={busy}
              onClick={onAttachPicked}
              data-testid="attachment-add"
            >
              {t('s10.att.add')}
            </Button>
          </div>
          {immutable && (
            <p className="text-[12px] text-ui-text-3" data-testid="attachment-immutable-note">
              {t('s10.att.runNote')}
            </p>
          )}
        </div>
      )}
      {error && (
        <p
          role="alert"
          className="text-[13px] font-medium text-ui-err"
          data-testid="attachment-error"
        >
          {error}
        </p>
      )}
      {state.loading ? (
        <p className="text-sm text-ui-text-3">{t('s10.att.loading')}</p>
      ) : state.error ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-ui-err">
            {state.error.message || t('s10.att.loadError')}
          </p>
          <Button size="sm" onClick={load}>
            {t('ux262.d.retry')}
          </Button>
        </div>
      ) : state.rows.length === 0 ? (
        <p
          className="rounded-lg border border-dashed border-ui-line px-3 py-3 text-sm text-ui-text-3"
          data-testid="attachments-empty"
        >
          {t('s10.att.none')}
        </p>
      ) : (
        <ul className="space-y-1.5">
          {rows.map((r) => (
            <li
              key={r.id}
              data-testid="attachment-item"
              data-invalid={r.invalid ? 'true' : 'false'}
              className="rounded-md border border-ui-line bg-ui-surface px-3 py-2 text-[13px]"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`font-semibold text-ui-text ${r.invalid ? 'line-through opacity-70' : ''}`}
                  data-testid="attachment-name"
                >
                  {r.fileName}
                </span>
                <span className="text-xs text-ui-text-3">{formatBytes(r.size, lang)}</span>
                <Badge tone="neutral">{clearanceDisplay(r.clearanceLevel, t)}</Badge>
                {r.invalid && (
                  <Badge tone="err" glyph="✕" data-testid="attachment-invalid-mark">
                    {t('s10.att.invalid')}
                  </Badge>
                )}
                <span className="ml-auto text-xs text-ui-text-3">
                  {r.createdByName || '—'} · {formatDateTime(r.createdAt)}
                </span>
              </div>
              {r.summary && (
                <p
                  className={`mt-0.5 text-ui-text-2 ${r.invalid ? 'line-through opacity-70' : ''}`}
                >
                  {r.summary}
                </p>
              )}
              {r.invalid && (
                <p
                  className="mt-0.5 text-xs text-ui-text-3"
                  data-testid="attachment-invalid-reason"
                >
                  {t('s10.att.invalidBy', {
                    name: r.invalidatedByName || r.invalidatedBy || '—',
                    when: r.invalidatedAt ? formatDateTime(r.invalidatedAt) : '',
                  })}
                  {r.invalidReason ? ` — ${r.invalidReason}` : ''}
                </p>
              )}
              <div className="mt-1.5 flex flex-wrap gap-2">
                <AttachmentDownload projectId={projectId} row={r} />
                {canWrite && !r.invalid && (
                  <Button
                    size="sm"
                    onClick={() => setTarget({ kind: 'invalidate', row: r })}
                    data-testid="attachment-invalidate"
                  >
                    {t('s10.att.invalidate')}
                  </Button>
                )}
                {canWrite && !immutable && (
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => setTarget({ kind: 'delete', row: r })}
                    data-testid="attachment-delete"
                  >
                    {t('s10.att.delete')}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <ReasonModal
        open={Boolean(target)}
        onClose={() => setTarget(null)}
        onConfirm={confirm}
        title={target?.kind === 'delete' ? t('s10.att.deleteTitle') : t('s10.att.invalidateTitle')}
        itemLabel={target?.row?.fileName}
        hint={target?.kind === 'delete' ? t('s10.att.deleteHint') : t('s10.att.invalidateHint')}
        confirmLabel={target?.kind === 'delete' ? t('s10.att.delete') : t('s10.att.invalidate')}
        tone={target?.kind === 'delete' ? 'danger' : 'primary'}
      />
    </div>
  )
}

function AttachmentDownload({ projectId, row }) {
  const { t } = useLang()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)

  useEffect(
    () => () => {
      pending.current = false
    },
    [],
  )

  async function download() {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const blob = await downloadDocument(projectId, row.documentId)
      if (pending.current) saveBlob(blob, row.fileName || 'ek')
    } catch (err) {
      if (pending.current) setError(err?.message || t('s10.att.downloadError'))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  return (
    <>
      <Button size="sm" loading={busy} onClick={download} data-testid="attachment-download">
        {busy ? t('ux262.d.preparing') : t('s10.att.download')}
      </Button>
      {error && (
        <span role="alert" className="text-ui-err">
          {error}
        </span>
      )}
    </>
  )
}
