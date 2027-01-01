// ============================================================================
//  DocumentPermissions.jsx — "Belge yetkileri" (07-belge-onayi-tasarimi §2.1, §5.3). Yalnız belge
//  yöneticisi açar (sahip, Proje Yürütücüsü, Proje Teknik Yürütücüsü, Yönetici); sunucu başkasına
//  403 DOCUMENT_PERMISSIONS_FORBIDDEN döner (veri temizlenir). Tek pencere: sahip tek satır (küçük
//  "Değiştir" bağlantısı seçimi açar; dört göz açıkken onaylayanlar sahip yapılamaz, sunucu 409
//  FOUR_EYES), ardından proje üyelerinin TEK listesi; her kişide iki kutu: "Onaylar" ve "Her zaman
//  düzenleyebilir" (açıklamalar sütun başlığı ipucunda). Kaydedilmemiş seçim sahiplik devrinde
//  korunur. Açık turda neyin değişeceği kaydetmeden önce gösterilir; asgari onaylayan satırı
//  yalnız eksikse uyarı olarak çıkar.
// ============================================================================
import { useCallback, useEffect, useMemo, useState } from 'react'
import Modal from '../common/Modal.jsx'
import { Button, SearchInput, Tooltip } from '../ui/index.js'
import { InlineForm } from './DocumentApprovalExtras.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { roleDisplayName } from '../../utils/roles.js'
import { foldLoose } from '../../utils/search.js'
import { documentApprovalErrorText } from '../../utils/errors.js'
import {
  getParticipants,
  saveParticipants,
  transferOwnership,
} from '../../services/documentApprovalService.js'
import SearchSelect from '../common/SearchSelect.jsx'

/** Sunucu yanıtı → { userId: { approve, edit } } */
export function selectionOf(data) {
  const out = {}
  for (const a of data?.approvers || []) out[a.userId] = { approve: true, edit: false }
  return out
}

/** Seçim → PUT gövdesi (kimliğe göre sıralı: kirli denetimi sıra farkını değişiklik saymaz). */
export function payloadOf(sel) {
  const approvers = []
  const editors = []
  for (const [userId, v] of Object.entries(sel || {})) {
    if (v.approve) approvers.push({ userId, editAlways: false })
  }
  approvers.sort((a, b) => (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0))
  return { approvers, editors }
}

/** İki seçim aynı PUT gövdesini mi üretir? */
export const sameSelection = (a, b) => JSON.stringify(payloadOf(a)) === JSON.stringify(payloadOf(b))

/**
 * Sahiplik devri adayları: etkin ve uygun üyeler, şimdiki sahip hariç; dört göz açıkken
 * onaylayanlar (kayıtlı ya da bu pencerede işaretli) hariç.
 */
export function ownerChoices(people, { ownerId, fourEyes, base = {}, sel = {} }) {
  return people.filter(
    (p) =>
      p.eligible && p.id !== ownerId && !(fourEyes && (base[p.id]?.approve || sel[p.id]?.approve)),
  )
}

function Check({ checked, disabled, tip, label, onChange, testId }) {
  const box = (
    <label
      className={`inline-flex min-h-6 min-w-6 items-center justify-center ${disabled ? 'opacity-60' : 'cursor-pointer'}`}
    >
      <input
        type="checkbox"
        className="ui-focus h-4 w-4"
        checked={checked}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => onChange(e.target.checked)}
        data-testid={testId}
      />
    </label>
  )
  return tip ? <Tooltip label={tip}>{box}</Tooltip> : box
}

export default function DocumentPermissions({
  open,
  projectId,
  doc,
  roundOpen = false,
  onClose,
  onSaved,
}) {
  const { t } = useLang()
  const [data, setData] = useState(null)
  const [sel, setSel] = useState({})
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [forbidden, setForbidden] = useState(false)
  const [transfer, setTransfer] = useState(false)
  const [newOwner, setNewOwner] = useState('')

  /** keepSelection: kaydedilmemiş seçim korunur (sahiplik devrinden sonra yeniden okuma). */
  const load = useCallback(
    async ({ keepSelection = false } = {}) => {
      setError('')
      try {
        const out = await getParticipants(projectId, doc.id)
        setData(out)
        if (!keepSelection) setSel(selectionOf(out))
        setForbidden(false)
      } catch (e) {
        if (e?.status === 403 || e?.code === 'DOCUMENT_PERMISSIONS_FORBIDDEN') {
          setForbidden(true)
          setData(null)
          setSel({})
        } else setError(documentApprovalErrorText(e, t, String(e)))
      }
    },
    [projectId, doc.id, t],
  )

  useEffect(() => {
    if (!open) return
    setData(null)
    setSel({})
    setQuery('')
    setTransfer(false)
    setNewOwner('')
    setForbidden(false)
    load()
  }, [open, load])

  const base = useMemo(() => selectionOf(data), [data])
  const people = useMemo(() => {
    if (!data) return []
    const map = new Map()
    for (const c of data.candidates || [])
      map.set(c.id, { id: c.id, name: c.name, role: c.role, eligible: true })
    for (const a of [...(data.approvers || []), ...(data.editors || [])])
      if (!map.has(a.userId)) map.set(a.userId, { id: a.userId, name: a.name, eligible: false })
    return [...map.values()].sort((a, b) => String(a.name).localeCompare(String(b.name), 'tr'))
  }, [data])

  const ownerId = data?.ownerId || null
  const fourEyes = Boolean(data?.requireFourEyes)
  const min = Math.max(1, data?.minApprovers || 1)
  const approverCount = Object.values(sel).filter((v) => v.approve).length
  const dirty = Boolean(data) && !sameSelection(sel, base)
  const added = people.filter((p) => sel[p.id]?.approve && !base[p.id]?.approve).map((p) => p.name)
  const removed = people
    .filter((p) => base[p.id]?.approve && !sel[p.id]?.approve)
    .map((p) => p.name)
  const q = foldLoose(query).trim()
  const shown = q ? people.filter((p) => foldLoose(p.name).includes(q)) : people
  const choices = ownerChoices(people, { ownerId, fourEyes, base, sel })

  const set = (id, key, value) =>
    setSel((s) => {
      const cur = s[id] || { approve: false, edit: false }
      const next = { ...cur, [key]: value }
      const out = { ...s }
      if (!next.approve && !next.edit) delete out[id]
      else out[id] = next
      return out
    })

  const save = async () => {
    setBusy(true)
    setError('')
    try {
      const out = await saveParticipants(projectId, doc.id, payloadOf(sel))
      await onSaved?.(out)
      onClose?.()
    } catch (e) {
      setError(documentApprovalErrorText(e, t, String(e)))
    } finally {
      setBusy(false)
    }
  }
  const doTransfer = async () => {
    setBusy(true)
    setError('')
    try {
      await transferOwnership(projectId, doc.id, newOwner)
      setTransfer(false)
      setNewOwner('')
      // Kaydedilmemiş onaylayan / düzenleyen seçimi korunur.
      await load({ keepSelection: dirty })
      await onSaved?.(null)
    } catch (e) {
      setError(
        e?.code === 'FOUR_EYES'
          ? t('bo.err.FOUR_EYES_OWNER')
          : documentApprovalErrorText(e, t, String(e)),
      )
    } finally {
      setBusy(false)
    }
  }

  const headTip = (label, tip) => (
    <Tooltip label={tip}>
      <span className="cursor-help text-center">{label}</span>
    </Tooltip>
  )

  return (
    <Modal
      persistent
      dirty={dirty}
      open={open}
      onClose={busy ? () => {} : onClose}
      title={t('bo.perm.title')}
      subtitle={`${doc.code} — ${doc.title}`}
      maxWidth="max-w-lg"
    >
      <div className="space-y-3" data-testid="doc-permissions">
        {forbidden && (
          <p
            role="alert"
            className="rounded-md bg-ui-err-bg px-3 py-2 text-[13px] text-ui-err"
            data-testid="doc-permissions-forbidden"
          >
            {t('bo.err.DOCUMENT_PERMISSIONS_FORBIDDEN')}
          </p>
        )}
        {!forbidden && !data && !error && (
          <p className="text-[13px] text-ui-text-3">{t('bo.panel.loading')}</p>
        )}
        {data && (
          <>
            {transfer ? (
              <InlineForm
                title={t('bo.perm.transferTo')}
                onClose={() => {
                  setTransfer(false)
                  setNewOwner('')
                }}
                busy={busy}
                testId="doc-permissions-owner-form"
              >
                <SearchSelect
                  value={newOwner}
                  onChange={(e) => setNewOwner(e.target.value)}
                  disabled={busy}
                  aria-label={t('bo.perm.transferTo')}
                  className="ui-focus min-h-6 w-full rounded-md border border-ui-field bg-ui-surface p-1.5 text-[13px]"
                  data-testid="doc-permissions-owner-select"
                >
                  <option value="">{t('bo.perm.transferTo')}</option>
                  {choices.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </SearchSelect>
                <Button
                  variant="primary"
                  className="w-full"
                  disabled={busy || !newOwner}
                  onClick={doTransfer}
                  data-testid="doc-permissions-owner-confirm"
                >
                  {t('bo.perm.transferConfirm')}
                </Button>
              </InlineForm>
            ) : (
              <p
                className="flex items-center gap-2 text-[13px] text-ui-text-2"
                data-testid="doc-permissions-owner"
              >
                <span className="min-w-0 truncate">
                  {t('bo.panel.owner', { name: data.ownerName || '—' })}
                </span>
                <button
                  type="button"
                  className="ui-focus min-h-6 shrink-0 font-semibold text-ui-accent-soft-fg underline-offset-2 hover:underline"
                  disabled={busy}
                  onClick={() => setTransfer(true)}
                  data-testid="doc-permissions-owner-transfer"
                >
                  {t('bo.perm.change')}
                </button>
              </p>
            )}

            <SearchInput
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('bo.perm.search')}
              aria-label={t('bo.perm.search')}
              data-testid="doc-permissions-search"
            />
            <div>
              <p className="mb-2 text-xs text-ui-text-2">{t('bo.perm.ownerOnly')}</p>
              <div className="grid grid-cols-[1fr_6rem] items-end gap-2 border-b border-ui-line pb-1 text-xs font-semibold text-ui-text-3">
                <span>{t('bo.perm.member')}</span>
                {headTip(t('bo.perm.approves'), t('bo.perm.tip.approves'))}
              </div>
              <ul
                className="max-h-72 divide-y divide-ui-line overflow-y-auto"
                data-testid="doc-permissions-list"
              >
                {shown.map((p) => {
                  const v = sel[p.id] || { approve: false, edit: false }
                  const isOwner = p.id === ownerId
                  const ownerBlocked = isOwner && fourEyes
                  const approveDisabled = busy || ownerBlocked || (!p.eligible && !v.approve)
                  const approveTip = ownerBlocked
                    ? t('bo.perm.tip.ownerFourEyes')
                    : !p.eligible
                      ? t('bo.perm.tip.ineligible')
                      : null
                  return (
                    <li
                      key={p.id}
                      className="grid grid-cols-[1fr_6rem] items-center gap-2 py-1.5"
                      data-testid={`doc-permissions-row-${p.id}`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-ui-text">
                          {p.name}
                          {isOwner && (
                            <span className="ml-1 text-xs text-ui-text-3">
                              {t('bo.perm.ownerTag')}
                            </span>
                          )}
                        </span>
                        {p.role && (
                          <span className="block truncate text-xs text-ui-text-3">
                            {roleDisplayName(null, p.role, t)}
                          </span>
                        )}
                      </span>
                      <span className="text-center">
                        <Check
                          checked={v.approve}
                          disabled={approveDisabled}
                          tip={approveTip}
                          label={t('bo.perm.approvesFor', { name: p.name })}
                          onChange={(on) => set(p.id, 'approve', on)}
                          testId={`doc-permissions-approve-${p.id}`}
                        />
                      </span>
                    </li>
                  )
                })}
                {shown.length === 0 && (
                  <li className="py-2 text-[13px] text-ui-text-3">{t('bo.perm.nobody')}</li>
                )}
              </ul>
            </div>
            {approverCount < min && (
              <p className="text-[13px] text-ui-warn" data-testid="doc-permissions-count">
                {t('bo.perm.countLow', { n: approverCount, min })}
              </p>
            )}
            {roundOpen && (added.length > 0 || removed.length > 0) && (
              <ul
                className="space-y-1 rounded-md bg-ui-warn-bg px-3 py-2 text-[13px] text-ui-warn"
                data-testid="doc-permissions-impact"
              >
                {removed.length > 0 && (
                  <li>{t('bo.perm.impact.removed', { names: removed.join(', ') })}</li>
                )}
                {added.length > 0 && (
                  <li>{t('bo.perm.impact.added', { names: added.join(', ') })}</li>
                )}
              </ul>
            )}
          </>
        )}
        {error && (
          <p
            role="alert"
            className="rounded-md bg-ui-err-bg px-3 py-2 text-[13px] text-ui-err"
            data-testid="doc-permissions-error"
          >
            {error}
          </p>
        )}
        {data && (
          <Button
            variant="primary"
            className="w-full"
            loading={busy}
            disabled={busy || !dirty}
            onClick={save}
            data-testid="doc-permissions-save"
          >
            {t('bo.perm.save')}
          </Button>
        )}
      </div>
    </Modal>
  )
}
