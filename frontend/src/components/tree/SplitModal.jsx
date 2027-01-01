// ============================================================================
//  SplitModal.jsx — Bir gereksinimi yeni kardeslere boler (Issue #9 / Adim 7).
//
//  Semantik (backend treeOps.js ile ayni): orijinalin text_id'si ve TUM
//  baglari/testleri korunur; yeni parcalar ayni ust gereksinime baglanir
//  (yapisal Satisfies) ama Verifies/Assigned-To bagsiz baslar.
// ============================================================================
import { useEffect, useState } from 'react'
import Modal from '../common/Modal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { errorText } from '../../utils/errors.js'
import { IconPlus, IconTrash } from '../common/Icons.jsx'
import { getDisplayLabel } from '../../utils/format.js'

export default function SplitModal({ open, node, onClose, onSubmit }) {
  const { t, lang } = useLang()
  const [titles, setTitles] = useState([''])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open) {
      setTitles([''])
      setError('')
    }
  }, [open])

  if (!node) return null

  const setAt = (i, value) => setTitles((prev) => prev.map((tt, k) => (k === i ? value : tt)))
  const addRow = () => setTitles((prev) => [...prev, ''])
  const removeRow = (i) => setTitles((prev) => prev.filter((_, k) => k !== i))
  const clean = titles.map((title) => title.trim()).filter(Boolean)

  const handleSubmit = async (e) => {
    e.preventDefault()
    // Bos basliklar gonderilmez (backend de filtreler, ama once burada).
    if (clean.length === 0) {
      setError(t('split.needTitle'))
      return
    }
    setBusy(true)
    setError('')
    try {
      await onSubmit(clean)
      onClose()
    } catch (err) {
      setError(errorText(err, t, t('form.saveError')))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      persistent
      open={open}
      onClose={onClose}
      title={t('split.title')}
      footer={
        <>
          <button type="submit" form="split-form" className="btn-primary" disabled={busy}>
            {t('split.submit')}
          </button>
          <button type="button" onClick={onClose} className="btn-secondary" disabled={busy}>
            {t('form.cancel')}
          </button>
        </>
      }
    >
      <form id="split-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-700">
          <div className="font-mono text-xs font-bold text-brand-700 dark:text-brand-300">
            {node.text_id}
          </div>
          <div className="min-w-0 [overflow-wrap:anywhere] text-sm text-slate-800 dark:text-slate-100">
            {getDisplayLabel(node).text}
          </div>
        </div>

        {/* Semantigi kullaniciya ACIKCA anlat */}
        <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
          <p>{t('split.info')}</p>
          <p className="mt-1">
            {lang === 'en'
              ? 'Comments stay with the original item. Each new item gets its own ID.'
              : 'Yorumlar asıl maddede kalır. Her yeni madde ayrı kimlik alır.'}
          </p>
        </div>

        {error && (
          <div className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-900/30 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="space-y-2">
          <div className="text-xs font-bold uppercase tracking-wide text-slate-400">
            {t('split.newParts')}
          </div>
          {titles.map((tt, i) => (
            <div key={i} className="flex gap-2">
              <input
                value={tt}
                onChange={(e) => setAt(i, e.target.value)}
                placeholder={t('split.partPlaceholder')}
                className="input flex-1"
                disabled={busy}
                data-testid={`split-title-${i}`}
              />
              {titles.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeRow(i)}
                  disabled={busy}
                  className="btn-ghost !px-2 text-rose-600"
                  aria-label={t('split.removePart')}
                >
                  <IconTrash size={15} />
                </button>
              )}
            </div>
          ))}
          <button type="button" onClick={addRow} disabled={busy} className="btn-secondary !py-1.5">
            <IconPlus size={14} /> {t('split.addPart')}
          </button>
        </div>

        <p role="status" className="text-sm font-medium text-ui-text">
          {lang === 'en'
            ? `New items · ${clean.length} · Blank titles skipped · ${titles.length - clean.length}`
            : `Yeni madde · ${clean.length} · Atlanacak boş başlık · ${titles.length - clean.length}`}
        </p>
      </form>
    </Modal>
  )
}
