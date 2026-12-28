// ============================================================================
//  TestRunModal.jsx  —  "Koştur": bir test senaryosunun yeni (append-only)
//  kosumunu kaydeder. Genel sonuc + adim sonuclari + ortam/build/not/kanit.
//  Istemci dogrulamasi sunucuyla ayni kurallari uygular (bkz.
//  utils/testVerification.js buildRunPayload); `expectedVersion` gonderilir,
//  409 VERSION_CONFLICT mevcut surum-cakismasi mesajiyla gosterilir.
//  Kanit dosyalari: once kosum kaydedilir, sonra her dosya Belge Kutuphanesine
//  yuklenip kosuma baglanir. Kosum ekleme-yalniz oldugu icin dosya hatasinda
//  kosum YENIDEN gonderilmez; yalniz kalan dosyalar yeniden denenir.
//  `queue` verilirse (toplu kosum, BatchRun) pencere kapanmaz, sira ilerler.
// ============================================================================
import { useEffect, useRef, useState } from 'react'
import Modal from '../common/Modal.jsx'
import FileField from '../common/FileField.jsx'
import { attachmentErrorText } from '../verification/AttachmentsPanel.jsx'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { uploadDocument } from '../../services/dataService.js'
import { createAttachment } from '../../services/verificationService.js'
import { RUN_RESULTS, STEP_RESULTS, buildRunPayload } from '../../utils/testVerification.js'
import { runSteps } from './runSteps.js'
import { TadText } from '../spec/TadText.jsx'
import { useRunSuccess } from './RunSuccess.jsx'

// Belge Kutuphanesinin kabul ettigi turler ve ust sinir (sunucu: documents.js).
const FILE_TYPES = [
  '.pdf',
  '.xlsx',
  '.xls',
  '.docx',
  '.txt',
  '.md',
  '.csv',
  '.png',
  '.jpg',
  '.jpeg',
  '.tif',
  '.tiff',
]
const MAX_FILE_SIZE = 20 * 1024 * 1024

/** Kosum kaydedilmeden once: kutuphanenin reddedecegi ilk dosyanin hatasi ({ key, name }). */
function fileProblem(files) {
  for (const f of files) {
    const dot = f.name.lastIndexOf('.')
    if (dot < 0 || !FILE_TYPES.includes(f.name.slice(dot).toLowerCase()))
      return { key: 'tf.files.type', name: f.name }
    if (f.size === 0 || f.size > MAX_FILE_SIZE) return { key: 'tf.files.size', name: f.name }
  }
  return null
}

const emptyForm = (steps, cycle, defaults) => ({
  result: '',
  // Adım 10: döngüden koşarken ortam / yapı döngüden dolu gelir, değiştirilebilir (16 §11).
  // Toplu koşumda bir önceki koşumun ortam / yapı değeri taşınır.
  environment: defaults?.environment ?? cycle?.environment?.name ?? '',
  build: defaults?.build ?? cycle?.build ?? '',
  notes: '',
  evidence: '',
  stepResults: steps.map(() => ({ result: 'Not Run', actual: '' })),
})

export default function TestRunModal({
  open,
  onClose,
  testCase,
  onSaved,
  cycle = null,
  // { index (1'den), total, onSkip, onNext }
  queue = null,
  // { environment, build }
  defaults = null,
}) {
  const { recordTestRun, refresh, projectId } = useApp()
  const success = useRunSuccess()
  const { t } = useLang()
  // Dosya yukleme Belge Kutuphanesi iznidir (`write`); kosuma baglamak `execute_test`.
  const canUpload = Boolean(useSafeAuth().can('write'))
  const steps = Array.isArray(testCase?.steps) ? testCase.steps : []
  const [form, setForm] = useState(() => emptyForm(steps, cycle, defaults))
  const [files, setFiles] = useState([])
  const [fileKey, setFileKey] = useState(0)
  // Kosum kaydedildi ama dosya(lar) eklenemedi: { runId, pending: [{ file, documentId? }] }
  const [saved, setSaved] = useState(null)
  const savedTestRef = useRef(null)
  // Surum cakismasi alan testin kimligi: yeni surumle form sifirlanirken ileti kalir.
  const conflictRef = useRef(null)
  const [error, setError] = useState('')
  // Gonderirken bulunan eksigin anahtari. Eksik tamamlaninca ileti kendiliginden kalkar.
  const [missing, setMissing] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) {
      savedTestRef.current = null
      return
    }
    // Kaydedilmis kosumun dosyalari beklerken veri tazelenmesi formu sifirlamaz.
    if (savedTestRef.current && savedTestRef.current === testCase?.id) return
    savedTestRef.current = null
    setForm(emptyForm(Array.isArray(testCase?.steps) ? testCase.steps : [], cycle, defaults))
    setFiles([])
    setFileKey((k) => k + 1)
    setSaved(null)
    setMissing('')
    setError(conflictRef.current === testCase?.id ? t('form.versionConflict') : '')
    conflictRef.current = null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, testCase?.id, testCase?.version, cycle?.id])

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))
  const setStep = (i, key, value) =>
    setForm((f) => ({
      ...f,
      stepResults: f.stepResults.map((s, idx) => (idx === i ? { ...s, [key]: value } : s)),
    }))
  const allPassed = () =>
    setForm((f) => ({ ...f, stepResults: f.stepResults.map((s) => ({ ...s, result: 'Passed' })) }))

  // Kayit surerken kapatilmaz (sonuc ve sira kaybolmasin).
  const close = () => {
    if (!saving) onClose()
  }
  const finish = () => (queue ? queue.onNext() : onClose())

  const attach = async (runId, items) => {
    const failed = []
    let reason = ''
    for (const item of items) {
      let { documentId } = item
      try {
        if (!documentId)
          documentId = (
            await uploadDocument(projectId, item.file, '', undefined, testCase.clearanceLevel)
          ).id
        await createAttachment(projectId, { entityType: 'testrun', entityId: runId, documentId })
      } catch (err) {
        // Onceki denemede baglanmissa is tamamdir.
        if (err?.code === 'ATTACHMENT_EXISTS') continue
        // Yuklenen belge hatirlanir: yeniden deneme yalniz baglar.
        failed.push({ file: item.file, documentId })
        reason ||= `${item.file.name}: ${attachmentErrorText(err, t)}`
      }
    }
    if (!failed.length) return finish()
    setSaved({ runId, pending: failed })
    setError(`${t('tf.files.failed')} ${reason}`)
    return undefined
  }

  const check = () => {
    const { error: key, payload } = buildRunPayload(form, steps, testCase?.version)
    return { problem: key ? { key } : fileProblem(files), payload }
  }

  const submit = async (e) => {
    e.preventDefault()
    if (saving) return
    if (saved) {
      setSaving(true)
      setError('')
      try {
        await attach(saved.runId, saved.pending)
      } finally {
        setSaving(false)
      }
      return
    }
    const { problem, payload } = check()
    setError('')
    setMissing(problem?.key || '')
    if (problem) return
    setSaving(true)
    conflictRef.current = null
    try {
      const res = await recordTestRun(
        testCase.id,
        cycle?.id ? { ...payload, cycleId: cycle.id } : payload,
      )
      savedTestRef.current = testCase.id
      success.recorded(res)
      onSaved?.(res, { environment: form.environment, build: form.build })
      if (files.length)
        await attach(
          res?.run?.id,
          files.map((file) => ({ file })),
        )
      else finish()
    } catch (err) {
      if (err?.code === 'VERSION_CONFLICT') {
        setError(t('form.versionConflict'))
        // Guncel surum okunur; yoksa her yeni deneme ayni 409'u alir.
        conflictRef.current = testCase.id
        await refresh?.()
      } else setError(err?.message || t('form.saveError'))
    } finally {
      setSaving(false)
    }
  }

  const needsNotes = form.result === 'Failed' || form.result === 'Blocked'
  const preliminary =
    form.result === 'Passed' &&
    (testCase?.approvalStatus !== 'Approved' ||
      !steps.length ||
      steps.some(
        (s, i) =>
          !s.action?.trim() || !s.expected?.trim() || form.stepResults[i]?.result !== 'Passed',
      ) ||
      !form.environment?.trim() ||
      !form.build?.trim() ||
      !form.evidence?.trim())
  const trail = runSteps(form.stepResults, open)
  const unmet = missing ? check().problem : null
  const message = error || (unmet?.key === missing ? t(unmet.key, { name: unmet.name }) : '')
  let submitLabel = t('tv.run.save')
  if (queue) submitLabel = t(queue.index < queue.total ? 'tf.batch.saveNext' : 'tf.batch.saveLast')
  if (saved) submitLabel = t('tf.files.retry')
  let dismissLabel = t('form.cancel')
  if (saved) dismissLabel = queue ? t('tf.batch.continue') : t('common.close')
  const subtitle = cycle?.id
    ? `${testCase?.text_id || ''} · ${cycle.planCode ? `${cycle.planCode} · ` : ''}${cycle.name || ''}`
    : testCase?.text_id

  const dialog = (
    <Modal
      persistent
      open={open}
      onClose={close}
      title={queue ? `${t('tv.run.title')} (${queue.index}/${queue.total})` : t('tv.run.title')}
      subtitle={subtitle}
      footer={
        <>
          <button
            type="submit"
            form="test-run-form"
            disabled={saving}
            data-testid="run-save"
            className="btn-primary disabled:opacity-60"
          >
            {saving ? t('tv.run.saving') : submitLabel}
          </button>
          {queue && !saved && (
            <button
              type="button"
              onClick={queue.onSkip}
              disabled={saving}
              data-testid="run-skip"
              className="btn-secondary disabled:opacity-60"
            >
              {t('tf.batch.skip')}
            </button>
          )}
          <button
            type="button"
            onClick={saved && queue ? queue.onNext : close}
            disabled={saving}
            data-testid="run-dismiss"
            className="btn-secondary disabled:opacity-60"
          >
            {dismissLabel}
          </button>
        </>
      }
    >
      <form id="test-run-form" onSubmit={submit} className="space-y-4" noValidate>
        {preliminary && (
          <p role="status" className="text-sm text-ui-text-2">
            {t('tv.provisional.notice')} {t('tv.provisional.hint')}
          </p>
        )}
        {message && (
          <div
            role="alert"
            data-testid="run-error"
            className="sticky top-0 z-10 rounded-lg border border-ui-err/40 bg-ui-err-bg px-3 py-2 text-sm font-medium text-ui-err"
          >
            {message}
          </div>
        )}

        {/* Kosum kaydedildikten sonra alanlar degistirilemez. */}
        <fieldset disabled={Boolean(saved)} className="min-w-0 space-y-4">
          <div>
            <label className="label" htmlFor="run-result">
              {t('tv.run.result')}
            </label>
            <select
              id="run-result"
              className="input"
              value={form.result}
              onChange={set('result')}
              data-testid="run-result"
            >
              <option value="">{t('tv.run.resultPick')}</option>
              {RUN_RESULTS.map((r) => (
                <option key={r} value={r}>
                  {t(`tv.run.res.${r}`)}
                </option>
              ))}
            </select>
          </div>

          {steps.length > 0 && (
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="label !mb-0">{t('tv.run.stepsTitle')}</span>
                <button
                  type="button"
                  onClick={allPassed}
                  data-testid="run-all-passed"
                  className="text-[11px] font-bold text-brand-600 hover:underline dark:text-brand-400"
                >
                  {t('tv.run.allPassed')}
                </button>
              </div>
              <ol className="run-step-trail">
                {steps.map((s, i) => (
                  <li
                    key={i}
                    data-testid="run-step"
                    {...trail(i)}
                    className="rounded-lg border border-slate-200 p-2 dark:border-slate-700"
                  >
                    <div className="mb-1.5 text-xs text-slate-600 dark:text-slate-300">
                      <span className="mr-1.5 font-bold">{t('tv.step.n', { n: i + 1 })}</span>
                      <TadText value={s.action} />
                      <div className="mt-0.5 whitespace-pre-wrap text-slate-500 dark:text-slate-400">
                        {t('tv.step.expected')}: <TadText value={s.expected} />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <select
                        className="input"
                        value={form.stepResults[i]?.result || 'Not Run'}
                        onChange={(e) => setStep(i, 'result', e.target.value)}
                        aria-label={`${t('tv.run.stepResult')} ${i + 1}`}
                        data-testid={`run-step-result-${i}`}
                      >
                        {STEP_RESULTS.map((r) => (
                          <option key={r} value={r}>
                            {t(`tv.step.res.${r}`)}
                          </option>
                        ))}
                      </select>
                      <input
                        className="input sm:col-span-2"
                        value={form.stepResults[i]?.actual || ''}
                        onChange={(e) => setStep(i, 'actual', e.target.value)}
                        placeholder={t('tv.run.actual')}
                        aria-label={`${t('tv.run.actual')} ${i + 1}`}
                        data-testid={`run-step-actual-${i}`}
                      />
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="run-env">
                {t('tv.run.env')}
              </label>
              <input
                id="run-env"
                className="input"
                value={form.environment}
                onChange={set('environment')}
                placeholder={t('tv.run.envPh')}
              />
            </div>
            <div>
              <label className="label" htmlFor="run-build">
                {t('tv.run.build')}
              </label>
              <input
                id="run-build"
                className="input"
                value={form.build}
                onChange={set('build')}
                placeholder={t('tv.run.buildPh')}
              />
            </div>
          </div>

          <div>
            <label className="label" htmlFor="run-notes">
              {t('tv.run.notes')}
              {needsNotes && <span className="ml-1 text-rose-600">*</span>}
            </label>
            <textarea
              id="run-notes"
              className="input min-h-[72px] resize-y"
              value={form.notes}
              onChange={set('notes')}
              aria-required={needsNotes}
              data-testid="run-notes"
            />
            {needsNotes && (
              <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">
                {t('tv.run.notesRequired')}
              </p>
            )}
          </div>

          <div>
            <label className="label" htmlFor="run-evidence">
              {t('tv.run.evidence')}
            </label>
            <textarea
              id="run-evidence"
              className="input min-h-[56px] resize-y"
              value={form.evidence}
              onChange={set('evidence')}
              placeholder={t('tv.run.evidencePh')}
            />
          </div>

          {canUpload && (
            <div>
              <span className="label">{t('tf.files')}</span>
              <FileField
                key={fileKey}
                multiple
                accept={FILE_TYPES.join(',')}
                disabled={saving || Boolean(saved)}
                ariaLabel={t('tf.files')}
                testId="run-files"
                onChange={(e) => setFiles(Array.from(e.target.files || []))}
              />
            </div>
          )}
        </fieldset>
      </form>
    </Modal>
  )
  return (
    <>
      {dialog}
      {success.feedback}
    </>
  )
}
