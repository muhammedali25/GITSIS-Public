// ============================================================================
//  DocumentApprovalExtras.jsx — belge onay penceresinin ekleri (50 madde 32, 33; 07-belge-onayi).
//    HandoverHistory  "devredildi → X" satırları (yeniden eskiye; gerekçe ve tarih). Asıl
//                     onaylayan kendi devrini "Onayınızı X kişisine devrettiniz" diye görür.
//    DelegateForm     Satır içi devir formu (panelin "⋯" menüsündeki "Onayı devret" açar): onaylayan
//                     kendi bekleyen onayını, belge yöneticisi herkesinkini devreder. Gerekçe zorunlu
//                     (en az 3 harf ya da rakam). Tek onay düğmesi; vazgeçmek ✕ ya da Esc.
//    InlineForm       Satır içi formların ortak çerçevesi (başlık + ✕, Esc kapatır).
//    useSignOff       Onay imza özeti: yazdırılabilir görünüm yeni sekmede ya da XLSX (menü öğeleri).
// ============================================================================
import { useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import { Button, IconButton } from '../ui/index.js'
import { IconClose } from '../common/Icons.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { documentApprovalErrorText } from '../../utils/errors.js'
import { formatDateTime } from '../../utils/format.js'
import { saveBlob } from '../../utils/download.js'
import { withNoScriptCsp } from '../../utils/documentView.js'
import { downloadSignOff } from '../../services/approvalTraceService.js'
import { delegateApproval } from '../../services/documentApprovalService.js'
import { atErrorKey } from '../../i18n/approvalTraceKeys.js'
import '../../styles/approval-trace.css'
import SearchSelect from '../common/SearchSelect.jsx'

const failText = (e, t) =>
  atErrorKey(e?.code) ? t(atErrorKey(e.code)) : documentApprovalErrorText(e, t, String(e))

/** Gerekçe kuralı (ReasonModal ile aynı): en az 3 harf ya da rakam. */
export const reasonOk = (text) => String(text || '').replace(/[^\p{L}\p{N}]/gu, '').length >= 3

export function HandoverHistory({ delegations = [], currentUserId }) {
  const { t } = useLang()
  if (!delegations.length) return null
  return (
    <div data-testid="doc-approval-handovers">
      <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-ui-text-3">
        {t('at.del.history')}
      </h3>
      <ul className="max-h-32 space-y-1 overflow-y-auto">
        {delegations.map((d) => (
          <li key={d.id} className="at-handover" data-testid={`doc-approval-handover-${d.id}`}>
            {d.fromId === currentUserId ? (
              <span>{t('at.del.mine', { to: d.toName })}</span>
            ) : (
              <span>
                <b>{d.fromName}</b> {t('at.del.arrow')} <b>{d.toName}</b>
              </span>
            )}
            {d.byId !== d.fromId && <span> · {t('at.del.byLead', { name: d.byName })}</span>}
            <span> · {formatDateTime(d.at)}</span>
            {d.reason && <span className="block text-ui-text-3">“{d.reason}”</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Satır içi form çerçevesi: başlık, ✕ ile kapatma; Esc de kapatır (pencerenin Esc'i tetiklenmez). */
export function InlineForm({ title, onClose, busy = false, testId, children }) {
  const { t } = useLang()
  return (
    <div
      className="space-y-2 rounded-md border border-ui-line p-2"
      data-testid={testId}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !busy) {
          e.stopPropagation()
          onClose()
        }
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold text-ui-text">{title}</span>
        <IconButton
          size="sm"
          label={t('bo.form.close')}
          disabled={busy}
          onClick={onClose}
          data-testid={testId ? `${testId}-close` : undefined}
        >
          <IconClose size={14} />
        </IconButton>
      </div>
      {children}
    </div>
  )
}

/** Devredilebilecek mi: açık tur; kendi onayı (geçerli onay verilmemiş) ya da belge yöneticisi. */
export function canDelegate(view, { manager = false, approvedByMe = false } = {}) {
  if (view?.state !== 'open') return false
  const mine = (view.approverIds || []).includes(view.currentUserId)
  return manager || (mine && !approvedByMe)
}

export function DelegateForm({ projectId, doc, view, manager = false, onClose, onDone }) {
  const { t } = useLang()
  const app = useApp()
  const [fromId, setFromId] = useState('')
  const [toId, setToId] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Aday listesi yalnız yöneticiye gelir; onaylayan proje üyeleri arasından seçer (sunucu denetler).
  const listed = view.approverIds || []
  const mine = listed.includes(view.currentUserId)
  const from = manager
    ? fromId || (mine ? view.currentUserId : listed[0] || '')
    : view.currentUserId
  const pool = view.candidates || (app?.assignees || []).map((p) => ({ id: p.id, name: p.name }))
  const options = pool.filter((c) => c.id && !listed.includes(c.id))
  const nameOf = new Map((view.approvers || []).map((a) => [a.id, a.name]))
  const ready = Boolean(from && toId && reasonOk(reason))

  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      await delegateApproval(projectId, doc.id, {
        toId,
        reason: reason.trim(),
        ...(from !== view.currentUserId ? { fromId: from } : {}),
      })
      onClose?.()
      await onDone?.()
    } catch (e) {
      const codes = e?.data?.items
      setError(failText(e, t) + (codes?.length ? ` (${codes.join(', ')})` : ''))
    } finally {
      setBusy(false)
    }
  }

  return (
    <InlineForm
      title={t(manager && !mine ? 'at.del.openLead' : 'at.del.open')}
      onClose={onClose}
      busy={busy}
      testId="doc-approval-delegate"
    >
      {manager && (
        <label className="at-field">
          {t('at.del.from')}
          <SearchSelect
            value={from}
            onChange={(e) => setFromId(e.target.value)}
            disabled={busy}
            className="ui-focus"
            data-testid="doc-approval-delegate-from"
          >
            {listed.map((id) => (
              <option key={id} value={id}>
                {nameOf.get(id) || id}
              </option>
            ))}
          </SearchSelect>
        </label>
      )}
      <label className="at-field">
        {t('at.del.to')}
        <SearchSelect
          value={toId}
          onChange={(e) => setToId(e.target.value)}
          disabled={busy || options.length === 0}
          className="ui-focus"
          data-testid="doc-approval-delegate-to"
        >
          <option value="">{options.length ? t('at.del.pick') : t('at.del.nobody')}</option>
          {options.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </SearchSelect>
      </label>
      <label className="at-field">
        {t('at.del.reason')}
        <textarea
          rows={2}
          maxLength={2000}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          disabled={busy}
          className="ui-focus"
          data-testid="doc-approval-delegate-reason"
        />
      </label>
      {error && (
        <p
          role="alert"
          className="text-[13px] text-ui-err"
          data-testid="doc-approval-delegate-error"
        >
          {error}
        </p>
      )}
      <Button
        variant="primary"
        className="w-full"
        loading={busy}
        disabled={busy || !ready}
        onClick={submit}
        data-testid="doc-approval-delegate-submit"
      >
        {t('at.del.submit')}
      </Button>
    </InlineForm>
  )
}

/**
 * Onay imza özeti: `run('html')` yazdırılabilir görünümü yeni sekmede açar (açılır pencere
 * engelleyicisi için sekme tıklama anında açılır), `run('xlsx')` dosyayı indirir.
 */
export function useSignOff(projectId, doc) {
  const { t, lang } = useLang()
  const [message, setMessage] = useState('')
  const run = async (format) => {
    setMessage('')
    const win = format === 'html' ? window.open('', '_blank') : null
    try {
      const { blob, filename } = await downloadSignOff(projectId, doc.id, format, lang)
      if (format === 'html') {
        const html = withNoScriptCsp(await blob.text())
        const out = new Blob([html], { type: 'text/html;charset=utf-8' })
        if (win) {
          const url = URL.createObjectURL(out)
          win.location.href = url
          setTimeout(() => URL.revokeObjectURL(url), 120000)
        } else {
          saveBlob(out, filename)
          setMessage(t('at.sign.popup'))
        }
      } else saveBlob(blob, filename)
    } catch (e) {
      win?.close()
      setMessage(failText(e, t))
    }
  }
  return { run, message }
}
