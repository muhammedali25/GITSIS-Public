// ============================================================================
//  DescriptionCellEditor.jsx — Adım 12 (A1): tablo hücresinden açılan KÜÇÜK zengin metin düzenleyicisi (açıklama).
//  Hücrenin yanında sabit konumlu iletişim kutusu (role=dialog): Ctrl+Enter kaydeder, Esc vazgeçer. Kayıt NORMAL hücre
//  yolundan gider (PATCH …/field, expectedVersion); hata olursa kutu AÇIK kalır, yazılan metin korunur ve hata
//  (değişiklik notu / talep seçimi dahil) kutuda gösterilir. Düzenleyici bağımlılıksız RichTextEditor'dır.
// ============================================================================
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLang } from '../../context/LanguageContext.jsx'
import useUnsavedGuard from '../../hooks/useUnsavedGuard.jsx'
import RichTextEditor from './RichTextEditor.jsx'
import CellFailure from './CellFailure.jsx'
import { cellFailureOf } from '../../utils/cellEdit.js'

const W = 560
// Kutunun yazım ipuçlarıyla birlikte yaklaşık yüksekliği (üst konum sınırı).
const H = 520
const QUALITY_ENTITY_TYPES = ['requirement', 'testcase']

export default function DescriptionCellEditor({
  anchorEl,
  row,
  projectId,
  entityType,
  label,
  onSubmit, // (html, extra) => Promise<void>; hata fırlatırsa kutu açık kalır
  onClose,
}) {
  const { t } = useLang()
  const [html, setHtml] = useState(row.description || '')
  const [busy, setBusy] = useState(false)
  const [fail, setFail] = useState(null)
  const [pos, setPos] = useState({ top: 80, left: 80 })
  const box = useRef(null)
  // Düzenleyici açılışta metni kendi biçimine çevirebilir; ancak kullanıcı yazınca değişmiş sayılır.
  const [typed, setTyped] = useState(false)
  const { requestClose, dialog } = useUnsavedGuard({
    open: true,
    dirty: typed && html !== (row.description || ''),
    onClose: () => onClose(false),
  })
  const outside = useRef(null)
  outside.current = busy ? null : requestClose
  // Dışarı basınca kutu kapanır; yazılmış metin varsa önce sorulur.
  useEffect(() => {
    const down = (e) => {
      if (box.current?.contains(e.target)) return
      if (e.target.closest?.('[role="dialog"], [role="alertdialog"], [role="menu"], .gx-toast'))
        return
      outside.current?.()
    }
    document.addEventListener('pointerdown', down, true)
    return () => document.removeEventListener('pointerdown', down, true)
  }, [])

  useLayoutEffect(() => {
    const r = anchorEl?.getBoundingClientRect?.()
    if (!r) return
    const left = Math.max(8, Math.min(r.left, window.innerWidth - W - 8))
    const top = Math.max(8, Math.min(r.bottom + 4, window.innerHeight - H))
    setPos({ top, left })
  }, [anchorEl])
  useEffect(() => {
    box.current?.querySelector('[contenteditable="true"]')?.focus?.()
  }, [])

  const save = async (extra = {}) => {
    setBusy(true)
    setFail(null)
    try {
      await onSubmit(html, extra)
      onClose(true)
    } catch (e) {
      setFail(cellFailureOf(e, t))
    } finally {
      setBusy(false)
    }
  }

  const panel = createPortal(
    <div
      ref={box}
      onInputCapture={() => setTyped(true)}
      role="dialog"
      aria-modal="false"
      aria-label={label}
      data-testid="cell-desc-dialog"
      style={{
        top: pos.top,
        left: pos.left,
        width: W,
        maxWidth: 'calc(100vw - 16px)',
        maxHeight: `calc(100vh - ${pos.top + 8}px)`,
      }}
      className="fixed z-50 overflow-auto rounded-lg border border-ui-line bg-ui-surface p-3 shadow-e3"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          onClose(false)
        } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault()
          if (!busy) save()
        }
      }}
    >
      <p className="mb-1.5 text-xs font-semibold text-ui-text-2">{label}</p>
      <RichTextEditor
        value={html}
        onChange={setHtml}
        minHeight={120}
        ariaLabel={label}
        quality={
          QUALITY_ENTITY_TYPES.includes(entityType)
            ? { itemType: row.type, entityType, entityId: row.id }
            : null
        }
      />
      {fail && (
        <CellFailure
          err={fail}
          row={row}
          projectId={projectId}
          entityType={entityType}
          onRetry={(extra) => save(extra)}
          onDismiss={() => setFail(null)}
        />
      )}
      <div className="mt-2 ui-dialog-actions">
        <span className="mr-auto text-[11px] text-ui-text-3">{t('cell.desc.hint')}</span>
        <button
          type="button"
          data-testid="cell-desc-save"
          disabled={busy}
          onClick={() => save()}
          className="ui-focus h-7 rounded-md bg-ui-accent px-3 text-[13px] font-semibold text-ui-accent-fg hover:brightness-110 disabled:opacity-60"
        >
          {t('cell.desc.save')}
        </button>
        <button
          type="button"
          data-testid="cell-desc-cancel"
          onClick={() => onClose(false)}
          className="ui-focus h-7 rounded-md border border-ui-field bg-ui-surface px-3 text-[13px] font-semibold text-ui-text hover:bg-ui-surface-2"
        >
          {t('cell.desc.cancel')}
        </button>
      </div>
    </div>,
    document.body,
  )
  return (
    <>
      {panel}
      {dialog}
    </>
  )
}
