import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import ContextActions, { actionTarget } from '../ui/ContextActions.jsx'
import { useDocumentWindow } from '../../context/DocumentWindow.jsx'
import * as api from '../../services/apiClient.js'
import { saveBlob } from '../../utils/download.js'
import { nativeDocumentFormat } from '../../utils/documentView.js'
import { uiHeading } from '../../utils/uiHeading.js'
import { registerDirty } from '../../utils/unsavedChanges.js'
import './EuroOfficeWorkspace.css'
import { bindOfficeTheme } from './officePalette.js'
import {
  IconAlert,
  IconCheck,
  IconDoc,
  IconDownload,
  IconEdit,
  IconEye,
  IconRefresh,
  IconTrash,
} from '../common/Icons.jsx'

const SCRIPT = '/euro-office/web-apps/apps/api/documents/api.js'
let loadingScript
let nextEditor = 0

// The library is shared. Only the editor instance belongs to a particular modal.
function loadEditor() {
  if (window.DocsAPI?.DocEditor) return Promise.resolve(window.DocsAPI.DocEditor)
  if (loadingScript) return loadingScript
  loadingScript = new Promise((resolve, reject) => {
    const url = new URL(SCRIPT, window.location.origin).href
    const existing = Array.from(document.scripts).find((s) => s.src === url)
    const script = existing || document.createElement('script')
    const done = () => {
      clearTimeout(timeout)
      script.removeEventListener('load', done)
      script.removeEventListener('error', done)
      if (window.DocsAPI?.DocEditor) resolve(window.DocsAPI.DocEditor)
      else {
        script.remove()
        reject(new Error('Editor unavailable'))
      }
    }
    const timeout = setTimeout(done, 20000)
    script.addEventListener('load', done)
    script.addEventListener('error', done)
    if (!existing) {
      script.src = url
      script.async = true
      document.head.appendChild(script)
    }
  }).finally(() => {
    loadingScript = null
  })
  return loadingScript
}

const actionIcons = {
  finish: IconCheck,
  apply: IconCheck,
  download: IconDownload,
  retry: IconRefresh,
  remove: IconTrash,
  resume: IconEdit,
}

const labels = {
  tr: {
    editor: 'Klasik Metin Editörü',
    sheet: {
      editor: 'Hesap Tablosu Editörü',
      modify: 'Hesap Tablosunu Düzenle',
      open: 'Hesap tablosu açılıyor…',
      loadFailed: 'Hesap Tablosu Yüklenemedi',
      review: 'Yorumlarınızı dokümanın yorum panelinden ekleyin.',
      incompatible: 'Bu hesap tablosu açılamadı. Kayıtlı XLSX dosyanız korundu.',
      incomplete: 'Hesap tablosu eksiksiz yüklenemedi. Kayıtlı XLSX dosyanız korundu.',
    },
    draftFile: 'Taslak',
    modify: 'Dokümanı Düzenle',
    compactSave: 'Kaydet',
    details: 'Editörden Çık Ve Doküman Bilgilerini Aç',
    view: 'Salt okunur',
    edit: 'Düzenleme',
    open: 'Editör açılıyor…',
    loadFailed: 'Doküman yüklenemedi',
    loadHelp: 'Editör dosyayı açamadı. Kayıtlı dokümanınız korunuyor. Yeniden deneyebilirsiniz.',
    review: 'Onay sürecinde yorumlarınızı GİTSİS üzerinden ekleyin.',
    live: 'Düzenlemeler önce taslağa yazılır.',
    dirty: 'Değişiklikler editörle eşitleniyor…',
    finish: 'Düzenlemeyi bitir ve kaydet',
    close: 'Kapat',
    retry: 'Tekrar dene',
    closing: 'Editörün kapanması bekleniyor. Açık bir uyarı varsa yanıtlayın.',
    waiting: 'Son değişikliklerin sunucuya ulaşması bekleniyor…',
    saving: 'Doküman kaydediliyor…',
    draft: 'Taslak revizyonu',
    download: 'Taslağı indir',
    apply: 'Taslağı uygula',
    discard: 'Taslağı sil',
    cancelSession: 'Oturumu iptal et',
    keep: 'Taslağı koru ve kapat',
    back: 'Geri dön',
    resume: 'Düzenlemeye devam et',
    leave: 'Düzenlemeyi bitirmek istiyor musunuz?',
    leaveHelp:
      'Kaydettiğinizde son taslak dokümana uygulanır. Korunan taslağı oturum kapandıktan sonra 24 saat içinde uygulayabilirsiniz.',
    recovery: 'Kaydedilmemiş taslak',
    recoveryHelp:
      'Bu taslak henüz dokümana uygulanmadı. Oturum kapandıktan sonra 24 saat içinde uygulayın veya bir kopyasını indirin.',
    prior:
      'Önceki oturum henüz kapanmadı. Başka bir sekmede açıksa önce orada düzenlemeyi bitirin.',
    confirm: 'Oturum ve taslağı silinsin mi?',
    confirmHelp:
      'Bu işlem geri alınamaz. Açık oturumdaki değişiklikler de kaybolabilir. Gerekirse önce taslağı indirin.',
    remove: 'Evet, taslağı sil',
    incomplete:
      'Dokümanın tamamı aynı gizlilik derecesiyle DOCX’e aktarılamadı. Görselleri, tabloları ve atıfları kontrol edin. Özgün doküman korundu.',
    incompatible:
      'Bu dokümanda klasik metin editörüne aktarılamayan öğeler var. Mevcut düzenleyicide çalışabilirsiniz.',
    changed:
      'Doküman veya sürecin aşaması değişti. Son değişiklikleri korumak için taslağınızı indirin ve dokümanı yeniden açın.',
    openingError: 'Editör açılamadı. Bağlantınızı kontrol edip tekrar deneyin.',
    editorError: 'Editör yanıt vermedi. Son değişiklikler henüz taslağa ulaşmamış olabilir.',
    checkError: 'Son kayıt durumu doğrulanamadı. Tekrar deneyin veya varsa taslağı indirin.',
    failed: 'Son değişiklikler alınamadı. Varsa kurtarılabilen son taslağı indirin.',
    applyError: 'Taslak uygulanamadı. Durumu yeniden kontrol edin veya taslağı indirin.',
    deleteError: 'Taslak silinemedi. Durumu yeniden kontrol edin.',
    downloadError: 'Taslak indirilemedi. Tekrar deneyin.',
    pending: 'Taslak durumu doğrulanana kadar bu pencereyi açık tutun.',
    busy: 'İşlem sürüyor…',
    leavePending: 'Kaydetmeden çık',
    risk: 'Son değişiklikler doğrulanamadı. Çıkarsanız yalnızca sunucuya ulaşan taslak kurtarılabilir.',
    exit: 'Yine de çık',
    readOnlyDraft: 'Taslağı yalnızca düzenleme yetkisi olan kullanıcı uygulayabilir.',
  },
  en: {
    sheet: {
      editor: 'Spreadsheet Editor',
      modify: 'Edit Spreadsheet',
      open: 'Opening spreadsheet…',
      loadFailed: 'Spreadsheet Could Not Be Loaded',
      review: 'Use the document comments panel to add comments.',
      incompatible: 'This spreadsheet could not be opened. Your saved XLSX file is intact.',
      incomplete: 'The spreadsheet could not be loaded in full. Your saved XLSX file is intact.',
    },
    loadFailed: 'Document could not be loaded',
    loadHelp:
      'The editor could not open this file. Your saved document is intact. You can try again.',
    editor: 'Classic Text Editor',
    draftFile: 'Draft',
    modify: 'Edit Document',
    compactSave: 'Save',
    details: 'Close Editor and Show Document Details',
    view: 'Read only',
    edit: 'Editing',
    open: 'Opening editor…',
    review: 'Add review comments in GİTSİS during approval.',
    live: 'Changes are written to a draft first.',
    dirty: 'Synchronizing editor changes…',
    finish: 'Finish editing and save',
    close: 'Close',
    retry: 'Retry',
    closing: 'Waiting for the editor to close. Respond to any open prompt.',
    waiting: 'Waiting for the server to receive the final changes…',
    saving: 'Saving document…',
    draft: 'Draft revision',
    download: 'Download draft',
    apply: 'Apply draft',
    discard: 'Delete draft',
    cancelSession: 'Cancel session',
    keep: 'Keep draft and close',
    back: 'Go back',
    resume: 'Continue editing',
    leave: 'Finish editing?',
    leaveHelp:
      'Saving applies the final draft to the document. Kept drafts are available for 24 hours after the session closes.',
    recovery: 'Unsaved draft',
    recoveryHelp:
      'This draft has not been applied to the document. Download or apply it within 24 hours after the session closes.',
    prior:
      'The previous session is still open. If it is running in another tab, finish editing there first.',
    confirm: 'Delete the session and its draft?',
    confirmHelp:
      'This cannot be undone. Edits in an open session may also be lost. Download a copy first if needed.',
    remove: 'Yes, delete draft',
    openingError: 'Could not open the editor. Check your connection and try again.',
    editorError: 'The editor did not respond. Recent changes may not have reached the draft.',
    checkError:
      'Could not confirm the final save status. Retry or download the draft if available.',
    failed: 'Could not retrieve the latest changes. Download the last available draft if possible.',
    applyError: 'Could not apply the draft. Check its status again or download a copy.',
    deleteError: 'Could not delete the draft. Check its status again.',
    downloadError: 'Could not download the draft. Please try again.',
    pending: 'Keep this window open until the draft status is confirmed.',
    busy: 'Working…',
    leavePending: 'Leave without saving',
    risk: 'Recent changes are unconfirmed. If you leave, only the draft received by the server can be recovered.',
    exit: 'Leave anyway',
    incomplete:
      'The full DOCX could not be created at the same classification. Review images, tables and references. The original is unchanged.',
    incompatible:
      'This document contains items that the classic editor cannot import. You can keep using the current editor.',
    changed:
      'The document or workflow changed. Download a copy of your draft and reopen the document.',
    readOnlyDraft: 'Only a user with edit permission can apply this draft.',
  },
}

const initial = {
  phase: 'open',
  revision: 0,
  editable: false,
  issue: null,
  dirty: false,
  busy: false,
}
const validRevision = (n) => Number.isSafeInteger(n) && n > 0

// Use the signed configuration as issued. A viewer must never mount an
// editing workbook, even if ownership changed while the request was pending.
function matchesEditor(config, spreadsheet, writable) {
  if (!config) return false
  const cell = config.documentType === 'cell'
  const xlsx = config.document?.fileType === 'xlsx'
  if (!spreadsheet) return !cell && !xlsx
  if (!cell || !xlsx) return false
  return writable || (config.editorConfig?.mode === 'view' && !config.document.permissions?.edit)
}

// One controller per document. Never put the signed config, URLs or server errors in UI state.
function sessionController({ root, permission, language, spreadsheet, host, update, finish }) {
  const abort = new AbortController()
  const { signal } = abort
  let editor,
    session,
    path,
    timer,
    watchdog,
    deadline,
    generation = 0
  let state = { ...initial }
  let intent = null
  let frameToken = 0
  let unbindTheme
  let closedWithoutDraft = false
  let sheetChanged = false

  function patch(fields) {
    if (signal.aborted) return
    // Editor synchronization does not commit the draft to the reviewed workbook.
    if (spreadsheet && (fields.dirty || fields.revision > 0)) {
      sheetChanged = true
      if (host.hasAttribute('data-sheet-source')) host.dataset.sheetSource = ''
    }
    state = { ...state, ...fields }
    update(state)
  }
  function stopPoll() {
    clearTimeout(timer)
    generation++
  }
  function destroy() {
    delete host.dataset.officeSource
    delete host.dataset.sheetSource
    unbindTheme?.()
    unbindTheme = undefined
    ++frameToken
    clearTimeout(watchdog)
    const current = editor
    editor = null
    try {
      current?.destroyEditor?.()
    } catch {
      /* The host is cleared even if the frame has gone away. */
    }
    host.replaceChildren()
  }
  function dispose() {
    stopPoll()
    abort.abort()
    destroy()
  }
  function exit(changed) {
    if (signal.aborted) return
    dispose()
    finish(changed)
  }
  async function mutate(remove = false) {
    if (signal.aborted || !permission.current || !state.editable || state.busy || !path || editor)
      return
    const revision = state.revision
    if (!remove && (state.phase !== 'ready' || !validRevision(revision))) return
    stopPoll()
    patch({ busy: true, saving: !remove, issue: null })
    try {
      if (remove) await api.del(path, undefined, { signal })
      else await api.post(path + '/apply', { revision }, { signal })
      exit(!remove)
    } catch (err) {
      // A lost response may hide a successful apply. Re-read before any further write.
      patch({
        phase: 'problem',
        issue: remove
          ? 'deleteError'
          : err?.code === 'EURO_SOURCE_CHANGED'
            ? 'changed'
            : 'applyError',
        busy: false,
        saving: false,
      })
    }
  }

  async function poll() {
    const current = ++generation
    const live = Boolean(editor)
    try {
      const res = await api.get(path, undefined, { signal })
      if (signal.aborted || current !== generation) return
      const { state: status, revision } = res
      if (!Number.isSafeInteger(revision) || revision < 0) throw new Error()
      if (status === 'applied') return exit(true)
      if (live) {
        closedWithoutDraft = status === 'closed' && revision === 0
        // A force-save during editing is a recovery point, never a commit.
        patch({
          revision,
          issue: status === 'failed' ? 'failed' : state.issue === 'checkError' ? null : state.issue,
        })
      } else if (status === 'closed' && revision === 0) {
        return exit(false)
      } else if (status === 'ready' && validRevision(revision)) {
        patch({ phase: 'ready', revision, issue: null, prompt: null })
        if (intent === 'apply') {
          intent = null
          await mutate()
        } else if (intent === 'keep') exit(false)
        return
      } else if (status !== 'editing' || Date.now() >= deadline) {
        patch({ phase: 'problem', revision, issue: status === 'failed' ? 'failed' : 'checkError' })
        return
      } else patch({ revision, phase: state.previous ? 'prior' : 'waiting' })
    } catch {
      if (signal.aborted || current !== generation) return
      if (!live) {
        patch({ phase: 'problem', issue: 'checkError' })
        return
      }
      patch({ issue: 'checkError' })
    }
    if (!signal.aborted && current === generation) timer = setTimeout(poll, live ? 4500 : 1200)
  }
  function waitForDraft() {
    stopPoll()
    destroy()
    deadline = Date.now() + 90000
    patch({ phase: 'waiting', issue: null })
    void poll()
  }
  function requestFinish(action) {
    if (!editor || state.phase === 'closing' || state.busy) return
    if (!state.editable) return exit(false)
    intent = action
    clearTimeout(watchdog)
    stopPoll()
    patch({ phase: 'closing', issue: null })
    const notClosed = () => {
      if (signal.aborted || state.phase !== 'closing') return
      intent = null
      patch({ phase: 'live', issue: 'editorError' })
      void poll()
    }
    watchdog = setTimeout(notClosed, 30000)
    try {
      if (typeof editor.requestClose === 'function') editor.requestClose()?.catch?.(notClosed)
      else waitForDraft()
    } catch {
      notClosed()
    }
  }
  async function connect() {
    let edit = permission.current
    patch({ phase: 'open', issue: null })
    try {
      // Do not reserve an edit session if the optional server is offline.
      const DocEditor = await loadEditor()
      if (signal.aborted) return
      if (!session) {
        edit = edit && permission.current
        closedWithoutDraft = false
        sheetChanged = false
        const theme = document.documentElement.classList.contains('dark') ? 'dark' : 'light'
        session = await api.post(root, { edit, lang: language, theme }, { signal })
        if (signal.aborted) return
        const editable =
          edit &&
          permission.current &&
          session?.editable === true &&
          (!spreadsheet ||
            (session.config?.editorConfig?.mode === 'edit' &&
              session.config?.document?.permissions?.edit !== false))
        if (!session?.id || !matchesEditor(session.config, spreadsheet, editable)) {
          session = null
          throw new Error()
        }
        path = root + '/' + encodeURIComponent(session.id)
        patch({ editable })
      }
      const target = document.createElement('div')
      target.id = 'euro-office-editor-' + ++nextEditor
      host.replaceChildren(target)
      const token = ++frameToken
      const active = () => !signal.aborted && token === frameToken
      const applyTheme = (loading) => {
        if (!active()) return
        unbindTheme?.()
        unbindTheme = bindOfficeTheme(host.querySelector('iframe'), { loading, spreadsheet })
      }
      const events = {
        ...session.config.events,
        onDocumentReady: () => {
          if (active() && state.phase === 'open') {
            if (spreadsheet) host.dataset.sheetSource = sheetChanged ? '' : session.officeHash || ''
            else host.dataset.officeSource = session.officeHash || ''
            applyTheme(false)
            clearTimeout(watchdog)
            patch({ phase: 'live', issue: null })
          }
        },
        onDocumentStateChange: (event) => {
          if (active()) patch({ dirty: Boolean(event?.data) })
        },
        onRequestClose: () => {
          if (!active()) return
          if (!state.editable) exit(false)
          else if (state.phase === 'closing') waitForDraft()
          else patch({ prompt: 'leave' })
        },
        onError: () => {
          if (active()) patch({ issue: 'editorError' })
        },
      }
      watchdog = setTimeout(() => {
        if (active() && state.phase === 'open') patch({ issue: 'editorError' })
      }, 30000)
      editor = new DocEditor(target.id, { ...session.config, events })
      const frame = host.querySelector('iframe')
      if (frame) {
        frame.addEventListener('load', () => applyTheme(state.phase === 'open'), { once: true })
        frame.tabIndex = 0
        frame.title = spreadsheet ? labels[language].sheet.editor : labels[language].editor
      }
      if (state.editable) void poll()
    } catch (err) {
      if (signal.aborted) return
      destroy()
      if (edit && err?.status === 409 && err.code === 'EURO_DRAFT_EXISTS' && err.data?.sessionId) {
        path = root + '/' + encodeURIComponent(err.data.sessionId)
        patch({ editable: edit, previous: true })
        waitForDraft()
      } else {
        const why = {
          EURO_INCOMPLETE_EXPORT: 'incomplete',
          EURO_UNSUPPORTED_CONTENT: 'incompatible',
          EURO_SOURCE_CHANGED: 'changed',
        }
        patch({ phase: 'error', issue: why[err?.code] || 'openingError' })
      }
    }
  }
  async function download() {
    if (signal.aborted || state.busy || !path || !validRevision(state.revision)) return
    patch({ busy: true })
    try {
      const blob = await api.downloadBlob(path + '/download', { signal })
      if (!signal.aborted) {
        const extension = spreadsheet ? 'xlsx' : 'docx'
        saveBlob(blob, `${labels[language].draftFile}-${state.revision}.${extension}`)
      }
      if (state.issue === 'downloadError') patch({ issue: null })
    } catch {
      patch({ issue: 'downloadError' })
    } finally {
      patch({ busy: false })
    }
  }
  function retry() {
    if (signal.aborted || state.busy) return
    if (state.phase === 'error') return void connect()
    if (editor) {
      if (!state.editable || (state.phase === 'open' && !state.dirty)) {
        stopPoll()
        destroy()
        if (session?.editable && !permission.current) return waitForDraft()
        if (closedWithoutDraft) session = null
        return void connect()
      }
      stopPoll()
      patch({ issue: null })
      void poll()
    } else waitForDraft()
  }
  function close() {
    if (state.busy || signal.aborted) return
    if (state.prompt) return patch({ prompt: null })
    if (state.phase === 'closing') return
    if (
      state.phase === 'open' &&
      state.issue === 'editorError' &&
      !state.dirty &&
      !validRevision(state.revision)
    )
      return exit(false)
    if (editor && state.editable) return patch({ prompt: 'leave' })
    if (['waiting', 'prior', 'problem'].includes(state.phase)) return patch({ prompt: 'risk' })
    exit(false)
  }
  // Defer the POST so a discarded StrictMode mount never allocates an extra session.
  queueMicrotask(() => {
    if (!signal.aborted) void connect()
  })
  return {
    dispose,
    close,
    retry,
    download,
    mutate,
    exit,
    prompt: (value) => {
      if (value === 'discard') stopPoll()
      if (!value && state.prompt === 'discard' && state.phase === 'prior')
        timer = setTimeout(poll, 1200)
      patch({ prompt: value })
    },
    end: (action) => {
      patch({ prompt: null })
      requestFinish(action)
    },
  }
}

export default function EuroOfficeWorkspace({
  projectId,
  doc,
  lang,
  onClose,
  canEdit,
  isOwner: owner,
  fileActions = [],
  toolbar,
  onRequestEdit,
}) {
  if (doc?.type?.authoringPurpose !== 'text' || !projectId || !doc.id) return null
  const spreadsheet = nativeDocumentFormat(doc) === 'xlsx'
  const isOwner = (owner ?? (!spreadsheet && canEdit)) && !doc.commentOnly
  const root = `/projects/${encodeURIComponent(projectId)}/spec-documents/${encodeURIComponent(doc.id)}/euro-office/session`
  return (
    <Workspace
      key={root + (spreadsheet ? ':xlsx' : ':docx')}
      root={root}
      doc={doc}
      spreadsheet={spreadsheet}
      language={lang === 'en' ? 'en' : 'tr'}
      onClose={onClose}
      edit={isOwner && canEdit === true && doc.rights?.canEditContent !== false}
      {...{ isOwner, fileActions }}
      toolbar={toolbar}
      onRequestEdit={onRequestEdit}
    />
  )
}

function Workspace({
  root,
  doc,
  spreadsheet,
  language,
  onClose,
  edit,
  toolbar,
  onRequestEdit,
  isOwner,
  fileActions,
}) {
  const host = useRef(null)
  const controller = useRef(null)
  const closeRef = useRef(onClose)
  const languageRef = useRef(language)
  const permission = useRef(edit)
  const { hostRef } = useDocumentWindow()
  const [state, setState] = useState(initial)
  const panel = useRef(null)
  const base = labels[language]
  const t = spreadsheet ? { ...base, ...base.sheet } : base
  const { phase, revision, editable, issue, busy, prompt } = state
  const draft = validRevision(revision)
  const live = ['open', 'live', 'closing'].includes(phase)
  const ready = phase === 'ready'
  const problem = phase === 'problem'
  const waiting = phase === 'waiting'
  const writable = editable && edit
  const title = doc.title || doc.documentNumber || doc.code || t.editor
  useEffect(() => {
    closeRef.current = onClose
    languageRef.current = language
    permission.current = edit
  }, [onClose, language, edit])
  useEffect(() => {
    const instance = sessionController({
      root,
      permission,
      spreadsheet,
      language: languageRef.current,
      host: host.current,
      update: setState,
      finish: (changed) => closeRef.current(changed),
    })
    controller.current = instance
    return () => {
      controller.current = null
      instance.dispose()
    }
  }, [root, spreadsheet])
  // Never remount a live signed editor on a permission refresh.
  useEffect(() => {
    if (!edit && editable && phase === 'live' && !issue) controller.current?.end('keep')
  }, [edit, editable, phase, issue])
  useEffect(() => {
    if (!editable) return
    const unregister = registerDirty(hostRef)
    function warn(event) {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => {
      unregister()
      window.removeEventListener('beforeunload', warn)
    }
  }, [editable, hostRef])
  useEffect(() => {
    if (prompt || ready || problem || phase === 'prior' || phase === 'error') panel.current?.focus()
  }, [prompt, ready, problem, phase])
  const action = (key, fn, kind = '') => {
    const Icon = actionIcons[key]
    return (
      <button type="button" className={'eow-button ' + kind} disabled={busy} onClick={fn}>
        {Icon && <Icon size={16} />}
        {uiHeading(t[key], language)}
      </button>
    )
  }
  const finish = () => controller.current?.end('apply')
  const getDraft = () => controller.current?.download()
  const tryAgain = () => controller.current?.retry()
  const save = action('finish', finish, 'eow-primary')
  const download = isOwner && action('download', getDraft)
  const retry = action('retry', tryAgain)
  const close = () => controller.current?.close()
  const message =
    phase === 'live' ? (editable ? (state.dirty ? t.dirty : t.live) : t.view) : t[phase]
  const opening = phase === 'open' && !state.dirty && !draft
  const loadFailed = opening && issue === 'editorError'
  const heading =
    prompt === 'discard'
      ? t.confirm
      : prompt === 'risk'
        ? t.leavePending
        : prompt
          ? t.leave
          : ready
            ? t.recovery
            : t.editor
  const canFinish = writable && (phase === 'live' || (issue && !opening))
  const canStart = isOwner && phase === 'live' && !writable && onRequestEdit
  const sessionMenu = !prompt && phase !== 'closing' && !waiting && !loadFailed && (
    <ContextActions
      label={title}
      items={[
        (live ? issue : problem || phase === 'error') && {
          key: 'retry',
          label: uiHeading(t.retry, language),
          onSelect: tryAgain,
          disabled: busy,
        },
        live &&
          canFinish && {
            key: 'finish',
            label: uiHeading(t.finish, language),
            onSelect: finish,
            disabled: busy,
          },
        isOwner &&
          draft && {
            key: 'download',
            label: uiHeading(t.download, language),
            onSelect: getDraft,
            disabled: busy,
          },
        live &&
          writable &&
          draft && {
            key: 'inspect',
            label: language === 'en' ? 'Review Recoverable Draft' : 'Kurtarılabilir Taslağı İncele',
            onSelect: close,
            disabled: busy,
          },
      ]}
    />
  )
  const controls = !prompt && live && phase !== 'closing' && !loadFailed && (
    <div {...actionTarget} className="eow-controls" lang={language}>
      {phase === 'live' &&
        !writable &&
        (canStart ? (
          <button type="button" className="eow-button" disabled={busy} onClick={onRequestEdit}>
            <IconEdit size={15} />
            {t.modify}
          </button>
        ) : (
          <span title={t.view} aria-label={t.view} role="img">
            <IconEye size={16} />
          </span>
        ))}
      {canFinish && (
        <button
          type="button"
          className="eow-button eow-primary"
          title={uiHeading(t.finish, language)}
          aria-label={uiHeading(t.finish, language)}
          disabled={busy}
          onClick={finish}
        >
          <IconCheck size={16} />
          {t.compactSave}
        </button>
      )}
      <button
        type="button"
        className="eow-button eow-details"
        onClick={close}
        title={t.details}
        aria-label={t.details}
        disabled={busy}
      >
        <IconDoc size={16} />
      </button>
      {isOwner && (
        <ContextActions
          label={title}
          items={[
            canStart && { key: 'edit', label: t.modify, onSelect: onRequestEdit, disabled: busy },
            ...fileActions,
          ]}
        />
      )}
    </div>
  )
  return (
    // The window owns visibility and inertness. Hiding just this flex item
    // during a flight or dock preview moves the review pane to the left.
    <section
      className="eow"
      lang={language}
      aria-label={title}
      data-office-format={spreadsheet ? 'xlsx' : 'docx'}
    >
      <div className="eow-layout">
        {toolbar ? createPortal(controls, toolbar) : controls}
        <div className="eow-stage">
          <div
            ref={host}
            className="eow-frame"
            hidden={!live}
            aria-busy={opening && !issue}
            aria-hidden={loadFailed || undefined}
            inert={prompt || loadFailed ? '' : undefined}
          />
          {opening && !prompt && !issue && (
            <div className="eow-loading" role="status">
              <div className={spreadsheet ? 'eow-grid' : 'eow-paper'} aria-hidden="true">
                {!spreadsheet && <IconDoc size={30} />}
                <span />
                <span />
                <span />
              </div>
              {t.open}
            </div>
          )}
          {loadFailed && !prompt && (
            <div className="eow-shade">
              <section className="eow-panel eow-load-error" role="alert">
                <IconAlert size={26} />
                <h3>{uiHeading(t.loadFailed, language)}</h3>
                <p>{t.loadHelp}</p>
                <div className="eow-actions">
                  {action('close', close)}
                  {action('retry', () => controller.current?.retry(), 'eow-primary')}
                </div>
              </section>
            </div>
          )}
          {live &&
            !prompt &&
            !loadFailed &&
            ((!opening && phase === 'open') || issue || phase === 'closing') && (
              <div className="eow-status">
                <span role={issue ? 'alert' : 'status'}>{issue ? t[issue] : message}</span>
                {issue && phase !== 'closing' && retry}
                {issue === 'editorError' &&
                  editable &&
                  action('leavePending', () => controller.current?.prompt('risk'))}
                {issue && draft && download}
              </div>
            )}
          {(prompt || !live) && (
            <div className="eow-shade">
              <section
                {...actionTarget}
                ref={panel}
                tabIndex={-1}
                className="eow-panel"
                aria-label={heading}
              >
                <h3>{uiHeading(heading, language)}</h3>
                {prompt ? (
                  <>
                    <p>
                      {prompt === 'leave'
                        ? t.leaveHelp
                        : prompt === 'risk'
                          ? t.risk
                          : t.confirmHelp}
                    </p>
                    {prompt === 'leave' && draft && (
                      <p>
                        {t.draft} {revision}
                      </p>
                    )}
                    {issue === 'downloadError' && (
                      <p className="eow-error" role="alert">
                        {t.downloadError}
                      </p>
                    )}
                    <div className="eow-actions">
                      {action(prompt === 'leave' ? 'resume' : 'back', () =>
                        controller.current?.prompt(null),
                      )}
                      {prompt === 'leave' && (
                        <>
                          {action('keep', () => controller.current?.end('keep'))}
                          {draft && download}
                          {writable && save}
                        </>
                      )}
                      {prompt === 'risk' &&
                        action('exit', () => controller.current?.exit(false), 'eow-danger')}
                      {prompt === 'discard' && (
                        <>
                          {draft && download}
                          {action(
                            'remove',
                            () => {
                              controller.current?.prompt(null)
                              void controller.current?.mutate(true)
                            },
                            'eow-danger',
                          )}
                        </>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    {(waiting || phase === 'prior') && <p role="status">{t[phase]}</p>}
                    {ready && <p>{writable ? t.recoveryHelp : t.readOnlyDraft}</p>}
                    {draft && (
                      <p>
                        {t.draft} {revision}
                      </p>
                    )}
                    {issue && (
                      <p className="eow-error" role="alert">
                        {t[issue]}
                      </p>
                    )}
                    {busy && <p role="status">{state.saving ? t.saving : t.busy}</p>}
                    <div className="eow-actions">
                      {!waiting && action(ready ? 'keep' : 'close', close)}
                      {draft && !waiting && download}
                      {(problem || phase === 'error') && retry}
                      {sessionMenu}
                      {!waiting &&
                        writable &&
                        action(
                          draft ? 'discard' : 'cancelSession',
                          () => controller.current?.prompt('discard'),
                          'eow-danger',
                        )}
                      {ready &&
                        writable &&
                        action('apply', () => controller.current?.mutate(), 'eow-primary')}
                    </div>
                  </>
                )}
              </section>
            </div>
          )}
        </div>
        {live && (
          <div {...actionTarget} className="eow-footer" role="status" title={t.review}>
            <span>{phase === 'live' ? message : t.pending}</span>
            {draft && (
              <span>
                {t.draft} {revision}
              </span>
            )}
            {sessionMenu}
          </div>
        )}
      </div>
    </section>
  )
}
