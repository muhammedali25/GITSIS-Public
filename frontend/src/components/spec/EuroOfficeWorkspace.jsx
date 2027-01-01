import { useEffect, useImperativeHandle, useRef, useState } from 'react'
import StatusText from '../ui/StatusText.jsx'
import { createPortal } from 'react-dom'
import ContextActions, { actionTarget } from '../ui/ContextActions.jsx'
import { useDocumentWindow } from '../../context/DocumentWindow.jsx'
import * as api from '../../services/apiClient.js'
import { saveBlob } from '../../utils/download.js'
import { documentFileName, nativeDocumentFormat } from '../../utils/documentView.js'
import { hasTranslation, translate } from '../../i18n/translate.js'
import { askChangeReason } from '../../utils/changeReason.js'
import { rejectedCells, rejectedText } from '../../utils/corruptFile.js'
import { formatDateTime, formatTime } from '../../utils/format.js'
import { emitNotice } from '../../utils/notify.js'
import { registerCloser, registerDirty } from '../../utils/unsavedChanges.js'
import './EuroOfficeWorkspace.css'
import { bindOfficeTheme, isSaveKey, officeDocument } from './officePalette.js'
import {
  IconAlert,
  IconCheck,
  IconDoc,
  IconDownload,
  IconEdit,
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
  save: IconCheck,
  saveClose: IconCheck,
  resume: IconEdit,
  download: IconDownload,
  retry: IconRefresh,
  discard: IconTrash,
}

const initial = {
  phase: 'open',
  revision: 0,
  editable: false,
  issue: null,
  refusal: null,
  expiresAt: null,
  // Not yet with the editor server, still in an open cell, not yet in the document.
  dirty: false,
  typing: false,
  changed: false,
  savedAt: null,
  busy: false,
  saving: false,
  // An earlier session was found while opening. `resumed`: its draft is open in this editor.
  previous: false,
  resumed: false,
  prompt: null,
  finishing: null,
  sealed: false,
  choices: null,
  picked: [],
}
const validRevision = (n) => Number.isSafeInteger(n) && n > 0
const pause = (ms) => new Promise((done) => setTimeout(done, ms))
const theme = () => (document.documentElement.classList.contains('dark') ? 'dark' : 'light')
// The server read the file and refused it. The author can only take the copy back.
const refusals = ['rejected', 'oversize']
const refusalOf = ({ rejected, limit, reason, cells, total }) =>
  rejected === true
    ? { issue: limit === true ? 'oversize' : 'rejected', refusal: { reason, cells, total } }
    : { issue: null, refusal: null }
const wordsFor = (language, spreadsheet) => (key, vars) => {
  const sheet = 'spec.office.sheet.' + key
  return translate(
    spreadsheet && hasTranslation(sheet) ? sheet : 'spec.office.' + key,
    vars,
    language,
  )
}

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
function sessionController({
  root,
  permission,
  reasonNeeded,
  language,
  spreadsheet,
  title,
  draftName,
  print,
  host,
  update,
  saved,
  finish,
}) {
  const abort = new AbortController()
  const { signal } = abort
  const say = wordsFor(language, spreadsheet)
  let editor,
    session,
    path,
    timer,
    watchdog,
    deadline,
    generation = 0
  let state = { ...initial }
  // What the closing editor is for: 'save', 'keep' or 'release'.
  let intent = null
  let frameToken = 0
  let unbindTheme
  let closedWithoutDraft = false
  let serverState = 'editing'
  let sheetChanged = false
  let opened = false
  let reserving = false
  let note = null
  let saving = null
  let released = null
  let afterExit = null
  // Edits as the editor reports them, as its server receives them, and as GİTSİS has a copy.
  let edits = 0
  let handed = 0
  let copied = 0
  // Typed in since the server last heard of it. Without typing the session ends after a week.
  let typed = false
  let idleAsked = false
  // The last copy asked for, until it comes: `{ mark, after }`.
  let asked = null
  // A save went out and its answer never came.
  let lost = false
  // The file the open editor started from, or its last save.
  let source = ''
  // A save with the editor open. `closeNext`: the window closes when it is done.
  let running = null
  let closeNext = false
  let confirmed = false
  // The change request question over the open editor. One answer covers the session.
  let answer = null
  let answered = false
  // A continued draft whose editor has not opened yet.
  let unopened = false

  function patch(fields) {
    if (signal.aborted) return
    const touched = fields.dirty || fields.revision > 0
    // Editor synchronization does not commit the draft to the reviewed workbook.
    if (spreadsheet && touched) {
      sheetChanged = true
      if (host.hasAttribute('data-sheet-source')) host.dataset.sheetSource = ''
    }
    // The editor reports `false` once it has sent the text away. That is not a save.
    state = { ...state, ...fields, changed: touched ? true : (fields.changed ?? state.changed) }
    update(state)
  }
  function edited() {
    edits++
    typed = true
    patch({ dirty: true })
  }
  function delivered() {
    handed = edits
    patch({ dirty: false })
  }
  // The editor's own API, reached as in sheetSelection.js. Another version may lack parts of it.
  function sdk() {
    const win = officeDocument(host.querySelector('iframe'))?.defaultView
    return win?.Common?.UI?.Themes?.api || win?.Asc?.editor
  }
  // Text typed into a cell is not in the workbook until the cell is left, and nothing reports it.
  // Runs before every decision about unsaved changes.
  function commitTyping() {
    if (!opened || !state.editable) return
    try {
      const own = sdk()
      own?.asc_closeCellEditor?.()
      if (!state.dirty && own?.asc_isDocumentModified?.()) edited()
    } catch {
      /* Another editor version must never block saving or closing. */
    }
  }
  function watchTyping() {
    if (!spreadsheet || !state.editable) return
    const token = frameToken
    try {
      // 0 left, 1 entered, 2 still empty. Above that the cell holds text or a formula.
      sdk()?.asc_registerCallback?.('asc_onEditCell', (mode) => {
        if (token !== frameToken) return
        if (mode > 2) typed = true
        patch({ typing: mode > 2 })
      })
    } catch {
      /* The cell is then only committed on save and close. */
    }
  }
  // Hands everything typed so far to the editor server. `true` keeps it from starting a save.
  async function flush() {
    commitTyping()
    const due = edits
    for (let turn = 0; handed < due && turn < 100 && !signal.aborted; turn++) {
      try {
        const own = sdk()
        if (turn % 10 === 0) own?.asc_Save?.(true)
        if (turn > 10 && own?.asc_isDocumentModified?.() === false) delivered()
      } catch {
        /* The editor's own events still tell when it is done. */
      }
      if (handed < due) await pause(100)
    }
    return handed >= due
  }
  // The server keeps everything this editor holds, so closing it needs no question.
  const untouched = () =>
    unopened
      ? edits === 0
      : !state.changed && !state.dirty && !state.typing && !validRevision(state.revision)
  function settle(result) {
    saving?.resolve(result)
    saving = null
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
    opened = false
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
  // Gives an unchanged session back, so the document does not look open elsewhere.
  // Never aborted with the window. A session that belongs to another tab is left alone.
  function release() {
    if (!path || !state.editable || state.previous || !untouched()) return Promise.resolve(false)
    // The key says that this very editor gives a continued draft back.
    const body = unopened ? { key: session.config.document.key } : {}
    released ??= api.post(path + '/close', body, { timeout: 10000 }).then(
      () => true,
      (err) => {
        released = null
        if (err?.code === 'EURO_SESSION_CHANGED') patch({ changed: true })
        return false
      },
    )
    return released
  }
  function dispose() {
    stopPoll()
    void release()
    abort.abort()
    destroy()
    settle({ ok: false })
  }
  function exit(changed) {
    if (signal.aborted) return
    settle({ ok: changed === true || !state.changed })
    const done = afterExit
    dispose()
    finish(changed)
    done?.()
  }
  // The document has the changes and the session is over.
  function complete() {
    saved()
    exit(true)
  }
  function restart() {
    stopPoll()
    destroy()
    session = path = intent = released = asked = null
    edits = handed = copied = 0
    unopened = answered = lost = false
    patch(initial)
    void connect()
  }
  // One reason covers every save of this session.
  async function askReason() {
    note ||= await askChangeReason({
      itemLabel: title,
      hint: say('reasonHint'),
      confirmLabel: say('reasonConfirm'),
    })
    return Boolean(note)
  }
  const applyDraft = (body) =>
    api.post(path + '/apply', body, {
      signal,
      timeout: 60000,
      ownNote: true,
      ...(note ? { headers: { 'X-Change-Note': encodeURIComponent(note) } } : {}),
    })
  async function mutate(remove = false) {
    if (signal.aborted || !permission.current || !state.editable || state.busy || !path || editor)
      return settle({ ok: false })
    const revision = state.revision
    if (!remove && (state.phase !== 'ready' || !validRevision(revision)))
      return settle({ ok: false })
    stopPoll()
    patch({ busy: true, saving: remove ? 'discard' : 'save', issue: null })
    const body = { revision, ...(state.choices ? { changeRequestIds: state.picked } : {}) }
    try {
      if (remove) {
        await api.del(path, undefined, { signal })
        if (signal.aborted) return
        return afterExit ? exit(false) : restart()
      }
      try {
        await applyDraft(body)
      } catch (err) {
        if (err?.code !== 'CHANGE_NOTE_REQUIRED' || signal.aborted) throw err
        // Nothing was applied. Without a reason the draft simply stays.
        note = null
        if (!(await askReason())) {
          patch({ busy: false, saving: false })
          return settle({ ok: false, cancelled: true })
        }
        if (signal.aborted) return
        await applyDraft(body)
      }
      complete()
    } catch (err) {
      if (signal.aborted) return
      // Nothing was applied. Several requests wait on this file, so its owner names the ones done.
      if (err?.code === 'CHANGE_REQUEST_CHOICE' && Array.isArray(err.data?.changeRequests))
        return patch({
          phase: 'ready',
          choices: err.data.changeRequests,
          picked: [],
          issue: null,
          busy: false,
          saving: false,
        })
      const named = !remove && err?.data?.reason && err.data.cells?.length
      // A lost response may hide a successful apply. Re-read before any further write.
      patch({
        phase: 'problem',
        issue: remove
          ? 'deleteError'
          : err?.code === 'EURO_SOURCE_CHANGED'
            ? 'changed'
            : named
              ? 'rejected'
              : 'saveFailed',
        ...(named ? { refusal: err.data } : {}),
        busy: false,
        saving: false,
      })
      settle({ ok: false })
    }
  }

  async function read() {
    const active = typed
    typed = false
    if (active) idleAsked = false
    let view
    try {
      view = await api.get(path, active ? { typed: 1 } : undefined, { signal })
      if (!Number.isSafeInteger(view?.revision) || view.revision < 0) throw new Error()
    } catch (err) {
      typed ||= active
      throw err
    }
    // A copy holds every edit up to the request it answers. Later copies hold them too.
    if (asked && view.revision > asked.after) {
      copied = asked.mark
      asked = null
    }
    return view
  }
  async function newer(revision, ms) {
    const until = Date.now() + ms
    for (;;) {
      await pause(700)
      const view = await read()
      if (view.state !== 'editing' || view.revision > revision || Date.now() >= until) return view
    }
  }
  // The kept copy, once it holds every edit up to `mark`. Only GİTSİS asks the editor server for
  // copies. With none on its way, 'unchanged' therefore means that the last one holds everything.
  async function freshCopy(mark) {
    for (let turn = 0; turn < 2; turn++) {
      const { result, revision } = await api.post(path + '/save', {}, { signal }).catch((err) => {
        // The request may have arrived all the same. Its copy then counts for the next attempt.
        if (!(err?.status < 500)) asked ||= { mark, after: state.revision }
        throw err
      })
      if (result === 'requested') asked = { mark, after: revision }
      else if (!asked) return read()
      const view = await newer(asked.after, 60000)
      if (view.state !== 'editing' || copied >= mark) return view
      // Not here in time. The next attempt goes on waiting for the same copy.
      if (asked) break
    }
    throw new Error()
  }
  // The same question as for a closed draft, asked over the open editor. Null when cancelled.
  function choose(choices) {
    return new Promise((done) => {
      answer = (picked) => {
        answer = null
        patch({ prompt: null, choices: null, picked: [], saving: picked && 'save' })
        done(picked)
      }
      patch({ prompt: 'choose', choices, picked: [], saving: false })
    })
  }
  // Writes the open editor's changes to the document. Throws when any of them may be missing.
  async function write() {
    if (!(await flush())) throw new Error()
    const mark = handed
    if (!state.changed) return { mark }
    let view = await freshCopy(mark)
    let body = answered ? { changeRequestIds: [] } : {}
    for (let turn = 0; ; turn++) {
      if (view.state !== 'editing') throw Object.assign(new Error(), { over: true })
      // Nothing is kept: the save whose answer was lost had succeeded, or every edit was undone.
      if (view.revision === 0) return lost ? { mark, officeHash: '' } : { mark }
      patch({ revision: view.revision, expiresAt: view.expiresAt })
      if (view.rejected) throw Object.assign(new Error(), { fields: refusalOf(view) })
      try {
        const done = await applyDraft({ revision: view.revision, live: true, ...body })
        answered ||= Boolean(body.changeRequestIds)
        return { mark, officeHash: done.officeHash || '', savedAt: done.savedAt }
      } catch (err) {
        if (signal.aborted) throw err
        if (err?.code === 'CHANGE_NOTE_REQUIRED') {
          note = null
          if (!(await askReason())) return { cancelled: true }
        } else if (err?.code === 'CHANGE_REQUEST_CHOICE') {
          const picked = await choose(err.data?.changeRequests || [])
          if (!picked) return { cancelled: true }
          body = { changeRequestIds: picked }
        } else {
          // A newer copy came, or the answer was lost. Look before writing again.
          if (turn > 2 || (err?.status < 500 && err.code !== 'EURO_DRAFT_MOVED')) throw err
          lost ||= !(err?.status < 500)
          view = await read()
        }
      }
    }
  }
  async function saveOpen() {
    stopPoll()
    patch({ saving: 'save', issue: null })
    // Short enough not to hold anyone up, long enough to be seen.
    const seen = pause(400)
    let done
    let failed
    try {
      done = await write()
    } catch (err) {
      failed = err || {}
      // The editor server has closed the session. Its last copy may be waiting.
      if (failed.status === 410)
        failed = await read().then(
          (view) => ({ over: view.state !== 'editing' }),
          (error) => (error?.status === 410 ? { fields: { issue: 'ended' } } : {}),
        )
    }
    await seen
    if (signal.aborted) return null
    const written = done?.officeHash !== undefined
    if (written) saved()
    // Closed meanwhile, for example because the right to edit was withdrawn.
    if (!editor || state.phase === 'closing') return { ok: Boolean(done && !done.cancelled) }
    if (failed?.over) {
      intent = 'save'
      patch({ finishing: 'save' })
      waitForDraft()
      return null
    }
    if (done && !done.cancelled) {
      const clean = edits === done.mark && !state.dirty && !state.typing
      if (written) source = done.officeHash
      asked = null
      lost = false
      sheetChanged = !clean
      if (spreadsheet) host.dataset.sheetSource = clean ? source : ''
      else host.dataset.officeSource = source
      patch({
        revision: 0,
        changed: !clean,
        refusal: null,
        saving: false,
        ...(written ? { savedAt: done.savedAt || new Date().toISOString() } : {}),
      })
      void poll()
      return { ok: true }
    }
    const { code, data, fields } = failed || {}
    patch({
      saving: false,
      ...(failed &&
        (fields ||
          (data?.reason && data.cells?.length
            ? { issue: 'rejected', refusal: data }
            : { issue: code === 'EURO_SOURCE_CHANGED' ? 'changed' : 'saveError' }))),
    })
    if (state.issue !== 'ended') void poll()
    return { ok: false, ...(failed ? {} : { cancelled: true }) }
  }
  function startSave() {
    running = saveOpen().then((result) => {
      const leaving = closeNext
      running = null
      closeNext = false
      // Without a result the final copy is awaited and saved when it comes.
      if (!result) return
      settle(result)
      if (!leaving || state.phase !== 'live') return
      patch({ sealed: false, prompt: null })
      if (!result.ok) afterExit = null
      else if (state.changed) patch({ prompt: 'leave' })
      else {
        confirmed = true
        requestFinish('release')
      }
    })
  }

  async function poll() {
    const current = ++generation
    const live = Boolean(editor)
    try {
      const res = await read()
      if (signal.aborted || current !== generation) return
      const { state: status, revision, expiresAt } = res
      if (status === 'applied') return complete()
      const { issue: refused, refusal } = refusalOf(res)
      const empty = status === 'closed' && revision === 0
      // The editor may still deliver a change it had not reported before the close.
      const late = empty && Boolean(released) && state.changed
      if (live) {
        serverState = status
        closedWithoutDraft = empty
        // A force-save during editing is a recovery point, never a commit. Report a
        // new refusal at once. Otherwise an unanswered editor keeps its own notice.
        const settled =
          ['checkError', ...refusals].includes(state.issue) ||
          (refused && revision !== state.revision)
        patch({
          revision,
          expiresAt,
          refusal,
          issue: status === 'failed' ? refused || 'failed' : (!settled && state.issue) || refused,
        })
        if (res.idle && endIdle()) return
      } else if (empty && !late) {
        if (state.previous) return restart()
        released = Promise.resolve(true)
        if (intent === 'save' || state.changed) emitNotice('spec.office.nothingSaved', 'info')
        return exit(false)
      } else if (status === 'ready' && validRevision(revision)) {
        patch({ phase: 'ready', revision, expiresAt, issue: null, prompt: null })
        if (intent === 'save') {
          intent = null
          await mutate()
        } else if (intent === 'keep') exit(false)
        return
      } else if (
        (status !== 'editing' && !late) ||
        // Another tab may stay open for hours. Only an own save has a time limit.
        (!state.previous && Date.now() >= deadline)
      ) {
        const issue = status === 'failed' ? refused || 'failed' : 'checkError'
        patch({ phase: 'problem', revision, expiresAt, refusal, issue })
        return settle({ ok: false })
      } else patch({ revision, phase: state.previous ? 'prior' : 'waiting' })
    } catch (err) {
      if (signal.aborted || current !== generation) return
      if (!live) {
        if (state.previous && err?.status === 410) return restart()
        patch({ phase: 'problem', issue: 'checkError' })
        return settle({ ok: false })
      }
      // Ended in another tab. Nothing typed from now on could be saved.
      if (err?.status === 410) return patch({ issue: 'ended' })
      patch({ issue: 'checkError' })
    }
    if (!signal.aborted && current === generation)
      timer = setTimeout(poll, live || Date.now() >= deadline ? 4500 : 1200)
  }
  // Nobody has typed here for a week. The editor closes and the server keeps what is unsaved.
  function endIdle() {
    commitTyping()
    if (running) answer?.(null)
    if (typed || running || state.busy || state.sealed || !['open', 'live'].includes(state.phase))
      return false
    // An editor that does not answer is asked once. Its own error message then stays.
    if (idleAsked) return false
    idleAsked = true
    patch({ prompt: null })
    emitNotice('spec.office.idleClosed', 'info')
    requestFinish(untouched() ? 'release' : 'keep')
    return true
  }
  function waitForDraft() {
    stopPoll()
    destroy()
    deadline = Date.now() + 90000
    patch({ phase: 'waiting', issue: null, saving: false, sealed: false })
    void poll()
  }
  // Back to the open editor. Nothing was closed and nothing was lost.
  function stay(fields) {
    clearTimeout(watchdog)
    intent = null
    confirmed = false
    patch({ phase: opened ? 'live' : 'open', finishing: null, sealed: false, ...fields })
    settle({ ok: false })
    void poll()
  }
  function requestFinish(action) {
    if (!editor || state.phase === 'closing' || state.busy) return settle({ ok: false })
    if (!state.editable) return exit(false)
    intent = action
    clearTimeout(watchdog)
    stopPoll()
    patch({ phase: 'closing', finishing: action, issue: null, saving: false, sealed: false })
    const notClosed = () => {
      if (signal.aborted || state.phase !== 'closing' || state.sealed) return
      stay({ issue: action === 'release' ? 'closeError' : 'editorError' })
    }
    watchdog = setTimeout(notClosed, 30000)
    const ask = () => {
      try {
        if (typeof editor.requestClose === 'function') editor.requestClose()?.catch?.(notClosed)
        else if (action === 'release') void leave()
        else waitForDraft()
      } catch {
        notClosed()
      }
    }
    if (!state.dirty) return ask()
    // The editor would ask about text it has not sent yet. It goes first.
    void flush().then(() => {
      if (!signal.aborted && state.phase === 'closing' && !state.sealed) ask()
    })
  }
  // Closes an unchanged session. The frame takes no more input while the server answers.
  async function leave() {
    clearTimeout(watchdog)
    stopPoll()
    patch({ phase: 'closing', finishing: 'release', sealed: true, issue: null })
    const ok = await release()
    if (signal.aborted) return
    if (ok && untouched()) return exit(confirmed)
    stay(untouched() ? { issue: 'closeError' } : { prompt: 'leave' })
  }
  function save() {
    // A second click joins the running save. An answered change request question continues it.
    if (saving && (running || !state.choices || state.busy)) return saving.promise
    if (!saving) {
      saving = {}
      saving.promise = new Promise((done) => {
        saving.resolve = done
      })
    }
    const { promise } = saving
    if (!state.editable || !permission.current || state.phase === 'closing') {
      if (closeNext) patch({ sealed: false })
      closeNext = false
      settle({ ok: false })
    } else if (signal.aborted) settle({ ok: false })
    else if (editor) startSave()
    else void mutate()
    return promise
  }
  // Ctrl+S does what the save button does, and nothing while that button is away.
  function saveKey() {
    if (editor && state.phase === 'live' && !state.prompt && !state.busy && permission.current)
      void save()
  }
  // Starts the editor with the configuration the server has just signed.
  function launch(DocEditor) {
    const target = document.createElement('div')
    target.id = 'euro-office-editor-' + ++nextEditor
    host.replaceChildren(target)
    const token = ++frameToken
    const active = () => !signal.aborted && token === frameToken
    const applyTheme = (loading) => {
      if (!active()) return
      unbindTheme?.()
      unbindTheme = bindOfficeTheme(host.querySelector('iframe'), {
        loading,
        spreadsheet,
        onPrint: print,
        onSave: saveKey,
      })
    }
    const events = {
      ...session.config.events,
      onDocumentReady: () => {
        if (!active() || opened) return
        opened = true
        unopened = false
        source = session.officeHash || ''
        if (spreadsheet) host.dataset.sheetSource = sheetChanged ? '' : source
        else host.dataset.officeSource = source
        applyTheme(false)
        watchTyping()
        if (state.phase !== 'open') return
        clearTimeout(watchdog)
        patch({ phase: 'live', issue: null })
      },
      onDocumentStateChange: (event) => {
        if (!active()) return
        if (event?.data) edited()
        else delivered()
      },
      onRequestClose: () => {
        if (!active() || state.sealed) return
        if (!state.editable) exit(false)
        else if (state.phase !== 'closing') close()
        else if (intent !== 'release') waitForDraft()
        else if (state.changed) stay({ prompt: 'leave' })
        else void leave()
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
      frame.title = say('editor')
    }
    if (state.editable) void poll()
  }
  // Continues with the kept draft in a new editor. The draft stays until it is saved.
  async function resume() {
    if (signal.aborted || state.busy || state.phase !== 'ready' || !permission.current) return
    stopPoll()
    patch({ busy: true, issue: null })
    const before = state
    try {
      const DocEditor = await loadEditor()
      if (signal.aborted) return
      if (reasonNeeded.current && !(await askReason())) return patch({ busy: false })
      if (signal.aborted) return
      const reply = await api.post(path + '/resume', {
        revision: before.revision,
        lang: language,
        theme: theme(),
      })
      session = reply
      released = null
      edits = handed = copied = 0
      asked = null
      lost = false
      unopened = true
      sheetChanged = true
      closedWithoutDraft = false
      serverState = 'editing'
      // The window has gone meanwhile. The draft waits for the next opening.
      if (signal.aborted) return void giveBack()
      if (reply?.editable !== true || !matchesEditor(reply.config, spreadsheet, true))
        throw new Error()
      patch({ ...initial, editable: true, resumed: true, revision: before.revision })
      launch(DocEditor)
    } catch (err) {
      if (signal.aborted) return
      destroy()
      if (unopened) await giveBack()
      // Continued in another tab, or a newer draft. Otherwise the document itself has changed.
      const view = [409, 410].includes(err?.status) && (await read().catch(() => ({})))
      if (signal.aborted) return
      if (view && (view.state !== 'ready' || view.revision !== before.revision)) {
        patch({ busy: false })
        return waitForDraft()
      }
      patch({
        ...before,
        busy: false,
        ...(view ? { phase: 'problem', issue: 'changed' } : { issue: 'openingError' }),
      })
    }
  }
  function giveBack() {
    unopened = false
    const key = session?.config?.document?.key
    return api.post(path + '/close', { key }, { timeout: 10000 }).catch(() => {})
  }
  async function connect() {
    let edit = permission.current
    patch({ phase: 'open', issue: null })
    try {
      // Do not reserve an edit session if the optional server is offline.
      const DocEditor = await loadEditor()
      if (signal.aborted) return
      if (!session) {
        // Asked before the editor takes the keyboard. Cancelling opens nothing.
        if (edit && reasonNeeded.current && !note) {
          const given = await askReason()
          if (signal.aborted) return
          if (!given) return exit(false)
        }
        edit = edit && permission.current
        closedWithoutDraft = false
        serverState = 'editing'
        sheetChanged = false
        released = null
        reserving = edit
        // Not aborted with the window. An answer that comes too late is given back at once.
        const reply = await api.post(root, { edit, lang: language, theme: theme() })
        reserving = false
        if (signal.aborted) {
          if (edit && reply?.editable === true && reply.id)
            void api
              .post(root + '/' + encodeURIComponent(reply.id) + '/close', {}, { timeout: 10000 })
              .catch(() => {})
          return
        }
        session = reply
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
      launch(DocEditor)
    } catch (err) {
      reserving = false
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
          EURO_SOURCE_CHANGED: 'changedOpening',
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
      if (!signal.aborted) saveBlob(blob, draftName(state.revision))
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
    if (!editor) {
      if (state.issue === 'saveFailed') intent = 'save'
      return waitForDraft()
    }
    if (state.issue === 'saveError') return void save()
    if (state.issue === 'closeError') return close()
    if (!state.editable || (state.phase === 'open' && untouched())) {
      stopPoll()
      destroy()
      if (session?.editable && (!permission.current || serverState === 'ready'))
        return waitForDraft()
      if (closedWithoutDraft) session = null
      return void connect()
    }
    stopPoll()
    patch({ issue: null })
    void poll()
  }
  // `done` runs once the session is over. It waits through the question until the user cancels.
  function close(done) {
    if (signal.aborted) return
    if (typeof done === 'function') afterExit = done
    // The running save comes first. The window closes when nothing is left unsaved.
    if (running) closeNext = true
    if (running || state.busy || state.prompt || state.phase === 'closing') return
    commitTyping()
    const { phase, issue } = state
    const ended = issue === 'ended'
    const unsure = editor ? ended && state.changed : phase === 'waiting' || issue === 'checkError'
    if (unsure) patch({ prompt: 'risk' })
    else if (!editor || !state.editable || ended) exit(false)
    else if (!untouched()) patch({ prompt: 'leave' })
    else if (opened) requestFinish('release')
    else void leave()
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
    save,
    saveKey,
    resume,
    exit,
    keep: () => {
      answer?.(null)
      patch({ prompt: null })
      requestFinish('keep')
    },
    discard: () => {
      patch({ prompt: null })
      void mutate(true)
    },
    // For the page around the editor. A viewer or a closed editor holds nothing.
    free: async () => {
      if (reserving) return false
      if (!state.editable) return true
      if (running) await running
      if (signal.aborted) return true
      if (state.phase === 'closing') return false
      commitTyping()
      patch({ sealed: true })
      const ok = (await release()) && !state.changed
      if (!ok) patch({ sealed: false })
      return ok
    },
    changed: () => state.changed || state.typing,
    answer: () => answer?.(state.picked),
    pick: (id, on) =>
      patch({ picked: on ? [...state.picked, id] : state.picked.filter((x) => x !== id) }),
    skipChoice: () => {
      patch({ choices: null, picked: [] })
      settle({ ok: false, cancelled: true })
    },
    prompt: (value) => {
      if (value === 'discard') stopPoll()
      if (!value) {
        answer?.(null)
        afterExit = null
        if (state.prompt === 'discard' && state.phase === 'prior') timer = setTimeout(poll, 1200)
      }
      patch({ prompt: value })
    },
    saveFromPrompt: () => {
      closeNext = true
      patch({ prompt: null, sealed: true })
      void save()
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
  sessionRef,
  onChanged,
  onSaved,
  onPrint,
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
      {...{ isOwner, fileActions, toolbar, onRequestEdit, sessionRef }}
      {...{ onChanged, onSaved, onPrint }}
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
  sessionRef,
  onChanged,
  onSaved,
  onPrint,
}) {
  const host = useRef(null)
  const controller = useRef(null)
  const closeRef = useRef(onClose)
  const changedRef = useRef(onChanged)
  const savedRef = useRef(onSaved)
  const printRef = useRef(onPrint)
  const docRef = useRef(doc)
  const languageRef = useRef(language)
  const permission = useRef(edit)
  const reasonNeeded = useRef(false)
  const { hostRef, paused } = useDocumentWindow()
  const [state, setState] = useState(initial)
  const panel = useRef(null)
  const say = wordsFor(language, spreadsheet)
  const { phase, revision, editable, issue, busy, prompt, finishing } = state
  const draft = validRevision(revision)
  const live = ['open', 'live', 'closing'].includes(phase)
  const ready = phase === 'ready'
  const problem = phase === 'problem'
  const waiting = phase === 'waiting'
  const writable = editable && edit
  const choices = writable && (ready || prompt === 'choose') ? state.choices : null
  // One main action for a kept draft. The rest waits in the menu.
  const keptMenu = ready && draft && writable && !choices && isOwner
  const title = doc.title || doc.documentNumber || doc.code || say('editor')
  const titleRef = useRef(title)
  // A draft of an earlier session is already kept. Leaving it again loses nothing.
  const unsaved = editable && (state.changed || state.typing) && !state.previous
  useEffect(() => {
    closeRef.current = onClose
    changedRef.current = onChanged
    savedRef.current = onSaved
    printRef.current = onPrint
    docRef.current = doc
    languageRef.current = language
    permission.current = edit
    reasonNeeded.current = doc.rights?.reasonRequired === true
    titleRef.current = title
  }, [onClose, onChanged, onSaved, onPrint, language, edit, doc, title])
  useEffect(() => {
    const instance = sessionController({
      root,
      permission,
      reasonNeeded,
      spreadsheet,
      language: languageRef.current,
      title: titleRef.current,
      draftName: (revision) =>
        documentFileName(
          docRef.current,
          spreadsheet ? 'xlsx' : 'docx',
          wordsFor(languageRef.current, spreadsheet)('draftFile') + '-' + revision,
        ),
      print: () => printRef.current?.(),
      host: host.current,
      update: setState,
      saved: () => savedRef.current?.(),
      finish: (changed) => closeRef.current(changed),
    })
    controller.current = instance
    return () => {
      controller.current = null
      instance.dispose()
    }
  }, [root, spreadsheet])
  useImperativeHandle(
    sessionRef,
    () => ({
      save: () => controller.current?.save() ?? Promise.resolve({ ok: true }),
      release: () => controller.current?.free() ?? Promise.resolve(true),
      get changed() {
        return controller.current?.changed() ?? false
      },
    }),
    [],
  )
  // Never remount a live signed editor on a permission refresh.
  useEffect(() => {
    const answering = !issue || ['saveError', 'changed', ...refusals].includes(issue)
    if (!edit && editable && phase === 'live' && answering) controller.current?.keep()
  }, [edit, editable, phase, issue])
  // The page itself has nothing to save. Its editor may be open in the window in front.
  useEffect(() => {
    if (paused) return
    const key = (event) => {
      if (!isSaveKey(event)) return
      event.preventDefault()
      if (!event.repeat) controller.current?.saveKey()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [paused])
  // The window asks the editor before it closes, even when nothing has changed yet.
  useEffect(() => {
    if (!editable) return
    return registerCloser(hostRef, (done) =>
      controller.current ? controller.current.close(done) : done(),
    )
  }, [editable, hostRef])
  useEffect(() => {
    if (!unsaved) return
    const unregister = registerDirty(hostRef, { office: true })
    function warn(event) {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    changedRef.current?.(true)
    return () => {
      unregister()
      window.removeEventListener('beforeunload', warn)
      changedRef.current?.(false)
    }
  }, [unsaved, hostRef])
  useEffect(() => {
    if (prompt || ready || problem || phase === 'prior' || phase === 'error') panel.current?.focus()
  }, [prompt, ready, problem, phase, choices])
  // A cancelled question hands the keyboard back to the editor.
  const asked = useRef(false)
  useEffect(() => {
    if (asked.current && !prompt && live) host.current?.querySelector('iframe')?.focus()
    asked.current = Boolean(prompt)
  }, [prompt, live])

  const action = (key, onClick, kind = '') => {
    const Icon = actionIcons[key]
    return (
      <button type="button" className={'eow-button ' + kind} disabled={busy} onClick={onClick}>
        {Icon && <Icon size={16} />}
        {say(key)}
      </button>
    )
  }
  const close = () => controller.current?.close()
  const save = () => void controller.current?.save()
  const getDraft = () => controller.current?.download()
  const tryAgain = () => controller.current?.retry()
  const cancel = () => controller.current?.prompt(null)
  // Asking the server again cannot change a refused or outdated file. Offer its copy instead.
  const final = ['changed', 'ended', ...refusals].includes(issue)
  const download = isOwner && draft && action('download', getDraft, final ? 'eow-primary' : '')
  const closedKey = { hyperlink: 'closedLink', formula: 'closedFormula' }[state.refusal?.reason]
  const word = (key, vars) => translate(key, vars, language)
  // The open editor can still be corrected. A closed one only leaves the kept copy.
  const named =
    issue === 'rejected' && closedKey
      ? live
        ? rejectedText(word, state.refusal)
        : state.refusal.cells?.length &&
          say(closedKey, { cells: rejectedCells(word, state.refusal) })
      : ''
  const issueText =
    issue && (named || say('error.' + (issue === 'failed' && !draft ? 'failedEmpty' : issue)))
  const opening = phase === 'open' && (!state.changed || state.resumed)
  const loadFailed = opening && issue === 'editorError'
  // Another attempt could not succeed. The author can only take the text out.
  const savable = writable && !['changed', 'ended'].includes(issue)
  const canFinish = savable && (phase === 'live' || (phase === 'open' && issue && !opening))
  const status = finishing && ['closing', 'waiting'].includes(phase) ? finishing : ''
  const heading = prompt
    ? say(
        { discard: draft ? 'discardAsk' : 'endPrior', risk: 'risk', choose: 'choose' }[prompt] ||
          'leave',
      )
    : choices
      ? say('choose')
      : ready
        ? say('recovery')
        : problem && issue === 'changed'
          ? say('sourceChanged')
          : waiting && status
            ? say('state.' + status)
            : say('editor')
  const kept = !editable ? 'view' : unsaved ? 'changed' : 'clean'
  const statusText =
    status || state.saving
      ? say('state.' + (status || state.saving))
      : opening
        ? say('opening')
        : issue === 'saveError'
          ? say('error.saveError')
          : kept === 'clean' && state.savedAt
            ? say('savedAt', { time: formatTime(state.savedAt) })
            : say('state.' + kept)
  const choiceList = choices && (
    <div className="eow-choices" role="group" aria-label={say('choose')}>
      {choices.map((c) => (
        <label key={c.id}>
          <input
            type="checkbox"
            checked={state.picked.includes(c.id)}
            disabled={busy}
            onChange={(e) => controller.current?.pick(c.id, e.target.checked)}
          />
          <span>
            {c.code} · {c.title}
            {c.intendedChange && <small>{c.intendedChange}</small>}
          </span>
        </label>
      ))}
    </div>
  )
  const controls = !prompt && live && phase !== 'closing' && !loadFailed && (
    <div {...actionTarget} className="eow-controls" lang={language}>
      {isOwner && phase === 'live' && !writable && onRequestEdit && (
        <button type="button" className="eow-button" disabled={busy} onClick={onRequestEdit}>
          <IconEdit size={15} />
          {say('edit')}
        </button>
      )}
      {canFinish && action('save', save, 'eow-primary')}
      <ContextActions
        label={title}
        items={[
          isOwner &&
            draft && {
              key: 'download',
              label: say('download'),
              onSelect: getDraft,
              disabled: busy,
            },
          ...fileActions,
          {
            key: 'close',
            label: say('close'),
            onSelect: close,
            disabled: busy,
            separatorBefore: true,
          },
        ]}
      />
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
            inert={prompt || loadFailed || state.sealed ? '' : undefined}
          />
          {opening && !prompt && !issue && (
            <div className="eow-loading" role="status">
              <div className={spreadsheet ? 'eow-grid' : 'eow-paper'} aria-hidden="true">
                {!spreadsheet && <IconDoc size={30} />}
                <span />
                <span />
                <span />
              </div>
              {say('opening')}
            </div>
          )}
          {loadFailed && !prompt && (
            <div className="eow-shade">
              <section className="eow-panel eow-load-error" role="alert">
                <IconAlert size={26} />
                <h3 data-preserve-case="">{say('loadFailed')}</h3>
                <p>{say('loadHelp')}</p>
                <div className="eow-actions">
                  {action('retry', tryAgain, 'eow-primary')}
                  {action('close', close)}
                </div>
              </section>
            </div>
          )}
          {live && !prompt && !loadFailed && (issue || (phase === 'closing' && !state.sealed)) && (
            <div className="eow-status">
              <span role={issue ? 'alert' : 'status'}>{issue ? issueText : say('closing')}</span>
              {issue && !final && action('retry', tryAgain)}
              {editable &&
                ['editorError', 'saveError', 'closeError'].includes(issue) &&
                action('leavePending', () => controller.current?.prompt('risk'))}
              {issue && download}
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
                onKeyDown={(e) => {
                  if (e.key !== 'Escape' || !prompt || busy) return
                  e.preventDefault()
                  e.stopPropagation()
                  cancel()
                }}
              >
                <h3 data-preserve-case="">{heading}</h3>
                {prompt ? (
                  <>
                    <p>
                      {say(
                        { discard: 'discardHelp', risk: 'riskHelp', choose: 'chooseHelp' }[
                          prompt
                        ] || 'leaveHelp',
                      )}
                    </p>
                    {choiceList}
                    <div className="eow-actions">
                      {prompt === 'leave' && (
                        <>
                          {savable &&
                            action(
                              'saveClose',
                              () => controller.current?.saveFromPrompt(),
                              'eow-primary',
                            )}
                          {action('keepClose', () => controller.current?.keep())}
                        </>
                      )}
                      {prompt === 'choose' &&
                        action('save', () => controller.current?.answer(), 'eow-primary')}
                      {prompt === 'risk' &&
                        action('exit', () => controller.current?.exit(false), 'eow-danger')}
                      {prompt === 'discard' &&
                        action(
                          draft ? 'discard' : 'endPrior',
                          () => controller.current?.discard(),
                          'eow-danger',
                        )}
                      {action('cancel', cancel)}
                    </div>
                  </>
                ) : (
                  <>
                    {(waiting || phase === 'prior') && <p role="status">{say(phase)}</p>}
                    {ready && (
                      <p>
                        {choices
                          ? say('chooseHelp')
                          : writable
                            ? say('recoveryHelp', { date: formatDateTime(state.expiresAt) })
                            : say('readOnlyDraft')}
                      </p>
                    )}
                    {choiceList}
                    {issue && (
                      <p className="eow-error" role="alert">
                        {issueText}
                      </p>
                    )}
                    {state.saving && <p role="status">{say('state.' + state.saving)}</p>}
                    <div className="eow-actions">
                      {ready &&
                        writable &&
                        (choices
                          ? action('save', save, 'eow-primary')
                          : action('resume', () => controller.current?.resume(), 'eow-primary'))}
                      {(phase === 'error' || (problem && !final)) &&
                        action('retry', tryAgain, 'eow-primary')}
                      {(problem || phase === 'prior' || (ready && !writable)) && download}
                      {writable &&
                        !choices &&
                        !waiting &&
                        !keptMenu &&
                        action(
                          draft ? 'discard' : 'endPrior',
                          () => controller.current?.prompt('discard'),
                          'eow-danger',
                        )}
                      {keptMenu && (
                        <ContextActions
                          label={title}
                          items={[
                            {
                              key: 'download',
                              label: say('download'),
                              onSelect: getDraft,
                              disabled: busy,
                            },
                            {
                              key: 'discard',
                              label: say('discard'),
                              icon: <IconTrash size={16} />,
                              onSelect: () => controller.current?.prompt('discard'),
                              disabled: busy,
                              danger: true,
                              separatorBefore: true,
                            },
                          ]}
                        />
                      )}
                      {!waiting &&
                        (choices
                          ? action('cancel', () => controller.current?.skipChoice())
                          : action('close', close))}
                    </div>
                  </>
                )}
              </section>
            </div>
          )}
        </div>
        {live && !opening && (
          <div {...actionTarget} className="eow-footer" role="status">
            <StatusText name={status || state.saving || (opening ? 'opening' : issue || kept)}>
              {statusText}
            </StatusText>
          </div>
        )}
      </div>
    </section>
  )
}
