// ============================================================================
//  MergeModal.jsx — Kardes gereksinimleri birlestirir (Issue #9 / Adim 7).
//
//  YIKICI ISLEM: en eski (createdAt) gereksinim hayatta kalir; digerlerinin
//  baglari ve alt gereksinimleri ona aktarilir. Emilenler cop kutusuna tasinir.
//
//  Hayatta kalani UI da hesaplar (onizleme icin) ama KARAR BACKEND'INDIR;
//  yanit dondukten sonra gercek survivor cagiran tarafta gosterilir.
// ============================================================================
import { useState } from 'react'
import Modal from '../common/Modal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { errorText } from '../../utils/errors.js'
import { getDisplayLabel } from '../../utils/format.js'

// Backend ile ayni kural: en eski createdAt; esitlikte text_id (dogal sira).
export function predictSurvivor(nodes) {
  return [...nodes].sort(
    (a, b) =>
      new Date(a.createdAt || 0) - new Date(b.createdAt || 0) ||
      String(a.text_id).localeCompare(String(b.text_id), undefined, { numeric: true }),
  )[0]
}

const MIN_REASON = 3

export default function MergeModal({ open, nodes, onClose, onSubmit }) {
  const { t, lang } = useLang()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [reason, setReason] = useState('')

  if (!open || !nodes || nodes.length < 2) return null

  const survivor = predictSurvivor(nodes)
  const absorbed = nodes.filter((n) => n.id !== survivor.id)

  const handleSubmit = async () => {
    setBusy(true)
    setError('')
    try {
      await onSubmit(
        nodes.map((n) => n.id),
        reason.trim(),
      )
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
      title={t('merge.title')}
      footer={
        <>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={busy || reason.trim().length < MIN_REASON}
            data-testid="merge-submit"
            className="btn-danger"
          >
            {t('merge.submit')}
          </button>
          <button type="button" onClick={onClose} className="btn-secondary" disabled={busy}>
            {t('form.cancel')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Yikici islem uyarisi */}
        <div className="rounded-lg bg-rose-50 px-3 py-2 text-xs leading-relaxed text-rose-700 dark:bg-rose-900/30 dark:text-rose-300">
          <p className="font-semibold">
            {lang === 'en'
              ? `Selected · ${nodes.length} · Retained · 1 · Moved to trash · ${absorbed.length}`
              : `Seçilen · ${nodes.length} · Korunacak · 1 · Çöp kutusuna taşınacak · ${absorbed.length}`}
          </p>
          <p className="mt-1">
            {lang === 'en'
              ? 'The oldest item keeps its ID and receives the links and child items. Comments stay with their original records. Retired codes cannot be reused. You cannot undo this merge here.'
              : 'En eski madde kimliğini korur. Bağlantılar ve alt maddeler bu maddeye aktarılır. Yorumlar kendi kayıtlarında kalır. Çöp kutusuna taşınan kodlar yeniden kullanılamaz. Birleştirme buradan geri alınamaz.'}
          </p>
        </div>

        {error && (
          <div className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-900/30 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="space-y-1.5">
          <div className="text-xs font-bold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
            {t('merge.survivor')}
          </div>
          <div
            data-testid="merge-survivor"
            className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 dark:border-emerald-700 dark:bg-emerald-900/20"
          >
            <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-300">
              {survivor.text_id}
            </span>
            <span className="ml-2 text-sm text-slate-800 dark:text-slate-100">
              {getDisplayLabel(survivor).text}
            </span>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-bold uppercase tracking-wide text-rose-600 dark:text-rose-400">
            {lang === 'en' ? 'Move to trash' : 'Çöp kutusuna taşınacaklar'}
          </div>
          {absorbed.map((n) => (
            <div
              key={n.id}
              className="rounded-lg border border-rose-200 px-3 py-2 dark:border-rose-800"
            >
              <span className="font-mono text-xs font-bold text-rose-700 line-through dark:text-rose-300">
                {n.text_id}
              </span>
              <span className="ml-2 text-sm text-slate-600 dark:text-slate-300">
                {getDisplayLabel(n).text}
              </span>
            </div>
          ))}
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="merge-reason"
            className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300"
          >
            {t('merge.reason')}
          </label>
          <textarea
            id="merge-reason"
            data-testid="merge-reason"
            className="input"
            rows={2}
            maxLength={500}
            value={reason}
            disabled={busy}
            placeholder={t('merge.reasonPh')}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
      </div>
    </Modal>
  )
}
