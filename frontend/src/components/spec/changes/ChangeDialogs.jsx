// ============================================================================
//  ChangeDialogs.jsx — Değişiklik kararlarının pencereleri (yerel pencere yok): ret notu
//  (isteğe bağlı), toplu kabul / ret onayı (sayıyla) ve geri al. Her pencere: başlık, alan ya da
//  sayı, tek onay. İstek başarıyla bitene dek açık ve meşgul kalır; hatada yazılan not kalır.
// ============================================================================
import { useEffect, useRef, useState } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import { ConfirmModal } from '../../common/ConfirmModal.jsx'
import { pendingWhat } from './BlockChangeStrip.jsx'

function NoteField({ id, value, onChange, testId }) {
  const { t } = useLang()
  return (
    <>
      <label className="mt-3 block text-xs font-semibold text-ui-text-2" htmlFor={id}>
        {t('bd.reject.note')}
      </label>
      <textarea
        id={id}
        className="input mt-1 min-h-[72px] w-full text-sm"
        value={value}
        maxLength={1000}
        onChange={(e) => onChange(e.target.value)}
        data-testid={testId}
      />
    </>
  )
}

export default function ChangeDialogs({ api }) {
  const { t } = useLang()
  const d = api.dialog
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const alive = useRef(true)
  useEffect(
    () => () => {
      alive.current = false
    },
    [],
  )
  useEffect(() => {
    setNote('')
    setBusy(false)
  }, [d])
  if (!d) return null
  /** Gönderir; başarıda pencereyi kanca kapatır, hatada pencere ve not kalır. */
  const submit = async (call) => {
    setBusy(true)
    let ok = false
    try {
      ok = await call()
    } finally {
      if (alive.current && !ok) setBusy(false)
    }
  }
  if (d.type === 'reject') {
    return (
      <ConfirmModal
        open
        title={t('bd.reject.title')}
        message={`${pendingWhat(t, d.p)} · ${(d.p.authors || []).map((a) => a.name).join(', ')}`}
        confirmLabel={t('bd.act.reject')}
        busy={busy}
        onClose={() => !busy && api.closeDialog()}
        onConfirm={() =>
          submit(() => api.act('reject', d.p, d.nodeId, { confirmed: true, note: note.trim() }))
        }
      >
        <NoteField id="tc-reject-note" value={note} onChange={setNote} testId="tc-reject-note" />
      </ConfirmModal>
    )
  }
  if (d.type === 'bulk') {
    const n = d.ids.length
    const accept = d.action === 'accept'
    return (
      <ConfirmModal
        open
        tone={accept ? 'primary' : 'danger'}
        title={t(accept ? 'bd.bulk.acceptTitle' : 'bd.bulk.rejectTitle')}
        message={[
          d.scope?.name ? `${d.scope.name} · ` : '',
          t('bd.count.pending', { n }),
          d.own ? ` · ${t('bd.bulk.ownSkipped', { n: d.own })}` : '',
        ].join('')}
        confirmLabel={t(accept ? 'bd.act.acceptAll' : 'bd.act.rejectAll')}
        confirmDisabled={n === 0}
        busy={busy}
        onClose={() => !busy && api.closeDialog()}
        onConfirm={() => submit(() => api.runBulk(d, accept ? undefined : note.trim()))}
      >
        {!accept && (
          <NoteField id="tc-bulk-note" value={note} onChange={setNote} testId="tc-bulk-note" />
        )}
      </ConfirmModal>
    )
  }
  if (d.type === 'revert') {
    return (
      <ConfirmModal
        open
        title={t('bd.revert.title')}
        message={[d.entry.code, d.entry.title].filter(Boolean).join(' — ')}
        confirmLabel={t('bd.act.revert')}
        busy={busy}
        onClose={() => !busy && api.closeDialog()}
        onConfirm={() => submit(() => api.runRevert(d.entry))}
      />
    )
  }
  return null
}
