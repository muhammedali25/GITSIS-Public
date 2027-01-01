// ============================================================================
//  RichDialogs.jsx — Zengin metin düzenleyicisinin pencereleri (14 §2.3, §2.4):
//   RefPicker  — "#KOD" iç öğe atfı ve belge / bölüm atfı seçici (sunucu araması, 06 §15)
//   LinkDialog — dış bağlantı (okurken tıklanamaz gösterilir)
//   ImageDialog — görsel: Belge Kütüphanesinden seç ya da yükle (PNG / JPEG), `<img data-file-id>`
//                 (yükleme ve seviye sınırı richImageUpload.js; yapıştırma / bırakma da onu kullanır)
// ============================================================================
import { useEffect, useId, useRef, useState } from 'react'
import Modal from '../common/Modal.jsx'
import FileField from '../common/FileField.jsx'
import { Button, Input } from '../ui/index.js'
import { searchProject } from '../../services/searchService.js'
import { listDocuments } from '../../services/dataService.js'
import { clearanceDisplay } from '../../utils/clearance.js'
import { richResolver } from '../../utils/richResolver.js'
import {
  RICH_IMAGE_EXT,
  isRichImageFile,
  richImageUploadFile,
  uploadRichImage,
} from './richImageUpload.js'
import { libraryFile } from '../../utils/libraryFile.js'
import { useT } from './useT.js'

const ALLOWED_SCHEME = /^(https?:|mailto:|file:)/i
export const isAllowedLink = (u) => ALLOWED_SCHEME.test(String(u || '').trim())

// --- Atıf seçici -----------------------------------------------------------------------------------
export function RefPicker({ open, mode = 'item', projectId, onPick, onClose, initialQuery = '' }) {
  const t = useT()
  const [q, setQ] = useState(initialQuery)
  const [rows, setRows] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const seq = useRef(0)
  const types = mode === 'item' ? 'requirement,testcase' : 'document,documentNode'

  useEffect(() => {
    if (open) {
      setQ(initialQuery)
      setRows([])
      setError('')
    }
  }, [open, initialQuery])

  useEffect(() => {
    if (!open || !projectId) return undefined
    const text = q.replace(/^#/, '').trim()
    if (text.length < 2) {
      setRows([])
      return undefined
    }
    const mine = ++seq.current
    const timer = setTimeout(async () => {
      setBusy(true)
      setError('')
      try {
        const res = await searchProject(projectId, { q: text, types, limit: 12 })
        if (mine !== seq.current) return
        setRows(res?.items || [])
      } catch (e) {
        if (mine === seq.current) setError(e?.message || t('rte.ref.error'))
      } finally {
        if (mine === seq.current) setBusy(false)
      }
    }, 250)
    return () => clearTimeout(timer)
  }, [open, q, projectId, types, t])

  if (!open) return null
  const pick = (r) => {
    if (r.type === 'documentNode')
      onPick({
        kind: 'node',
        id: r.id,
        docId: r.documentId,
        code: r.documentCode,
        label: `${r.documentCode} §${r.sectionNumber || ''} ${r.title || ''}`.trim(),
      })
    else if (r.type === 'document')
      onPick({ kind: 'doc', id: r.id, code: r.code, label: `${r.code} — ${r.title || ''}` })
    else
      onPick({
        kind: 'item',
        id: r.id,
        code: r.code,
        label: `${r.code} — ${r.title || ''}`,
        entityType: r.type,
      })
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t(mode === 'item' ? 'rte.ref.item.title' : 'rte.ref.doc.title')}
      subtitle={t(mode === 'item' ? 'rte.ref.item.sub' : 'rte.ref.doc.sub')}
      maxWidth="max-w-lg"
    >
      <div className="space-y-2" data-testid="ref-picker">
        <Input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label={t('rte.ref.search')}
          data-ot-arama=""
          placeholder={t('rte.ref.searchPh')}
          data-testid="ref-search"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && rows[0]) {
              e.preventDefault()
              pick(rows[0])
            }
          }}
        />
        {error && (
          <p role="alert" className="text-[13px] text-ui-err">
            {error}
          </p>
        )}
        {busy && <p className="text-xs text-ui-text-3">{t('rte.loading')}</p>}
        {!busy && q.replace(/^#/, '').trim().length >= 2 && rows.length === 0 && !error && (
          <p className="text-[13px] text-ui-text-3" data-testid="ref-empty">
            {t('rte.ref.none')}
          </p>
        )}
        <ul className="max-h-72 divide-y divide-ui-line overflow-auto rounded-md border border-ui-line">
          {rows.map((r) => (
            <li key={`${r.type}-${r.id}`}>
              <button
                type="button"
                onClick={() => pick(r)}
                data-testid="ref-result"
                className="ui-focus flex w-full items-baseline gap-2 px-3 py-1.5 text-left text-[13px] hover:bg-ui-accent-soft"
              >
                <span className="shrink-0 font-mono text-xs font-bold text-ui-accent-soft-fg">
                  {r.type === 'documentNode'
                    ? `${r.documentCode} §${r.sectionNumber || ''}`
                    : r.code}
                </span>
                <span className="min-w-0 truncate text-ui-text">{r.title}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  )
}

// --- Dış bağlantı ------------------------------------------------------------------------------------
export function LinkDialog({ open, initialText = '', onSubmit, onClose }) {
  const t = useT()
  const [url, setUrl] = useState('')
  const [text, setText] = useState(initialText)
  useEffect(() => {
    if (open) {
      setUrl('')
      setText(initialText)
    }
  }, [open, initialText])
  if (!open) return null
  const ok = isAllowedLink(url)
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('rte.link.title')}
      subtitle={t('rte.link.sub')}
      maxWidth="max-w-md"
      footer={
        <div className="ui-dialog-actions">
          <Button
            variant="primary"
            disabled={!ok}
            onClick={() => onSubmit({ url: url.trim(), text: text.trim() || url.trim() })}
            data-testid="link-insert"
          >
            {t('rte.link.insert')}
          </Button>
          <Button onClick={onClose}>{t('rte.cancel')}</Button>
        </div>
      }
    >
      <div className="space-y-3">
        <label className="block text-xs font-semibold text-ui-text-2">
          {t('rte.link.url')}
          <Input
            autoFocus
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder={t('rte.link.urlPh')}
            data-testid="link-url"
          />
        </label>
        {url && !ok && (
          <p role="alert" className="text-xs text-ui-err" data-testid="link-bad">
            {t('rte.link.badScheme')}
          </p>
        )}
        <label className="block text-xs font-semibold text-ui-text-2">
          {t('rte.link.text')}
          <Input value={text} onChange={(e) => setText(e.target.value)} data-testid="link-text" />
        </label>
        <p className="text-xs text-ui-text-3">{t('rte.link.hint')}</p>
      </div>
    </Modal>
  )
}

// --- Görsel ---------------------------------------------------------------------------------------------
export const isLibraryImage = (d) => RICH_IMAGE_EXT.test(d?.fileName || d?.name || '')

export function ImageDialog({ open, projectId, documentId, itemClearance, onSubmit, onClose }) {
  const t = useT()
  const [docs, setDocs] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [alt, setAlt] = useState('')
  const [width, setWidth] = useState('')
  const [picked, setPicked] = useState(null)
  const [thumbs, setThumbs] = useState({})
  const widthHint = useId()

  useEffect(() => {
    if (!open || !projectId) return undefined
    let alive = true
    setLoading(true)
    setError('')
    setPicked(null)
    setFile(null)
    setAlt('')
    setWidth('')
    listDocuments(projectId)
      .then((r) => alive && setDocs((Array.isArray(r) ? r : r?.data || []).filter(isLibraryImage)))
      .catch((e) => alive && setError(e?.message || t('rte.img.loadError')))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [open, projectId, t])

  // Küçük resimler: kimlik doğrulamalı rotadan (yalnız görünür liste, en çok 12).
  useEffect(() => {
    let alive = true
    for (const d of docs.slice(0, 12)) {
      richResolver.imageUrl(projectId, d.id).then((u) => {
        if (alive && u) setThumbs((m) => ({ ...m, [d.id]: u }))
      })
    }
    return () => {
      alive = false
    }
  }, [docs, projectId])

  if (!open) return null
  const pickedDoc = docs.find((d) => d.id === picked) || null
  // Görselin sınıfı öğenin sınıfını aşamaz.
  const validFile = isRichImageFile(file)
  const widthOk = !width || /^\d{2,4}$/.test(width)

  const submit = async () => {
    setError('')
    let id = picked
    if (!id && validFile) {
      setBusy(true)
      try {
        id = await uploadRichImage(projectId, richImageUploadFile(file), {
          documentId,
          itemClearance,
        })
      } catch (e) {
        setError(e?.message || t('rte.img.uploadError'))
        setBusy(false)
        return
      }
      setBusy(false)
    }
    if (!id) return
    onSubmit({ fileId: id, alt: alt.trim(), width: width ? Number(width) : null })
  }

  return (
    <Modal
      persistent
      open={open}
      onClose={onClose}
      title={t('rte.img.title')}
      subtitle={t('rte.img.sub')}
      maxWidth="max-w-xl"
      footer={
        <div className="ui-dialog-actions">
          <Button
            variant="primary"
            loading={busy}
            disabled={(!picked && !validFile) || !widthOk}
            onClick={submit}
            data-testid="image-insert"
          >
            {t('rte.img.insert')}
          </Button>
          <Button onClick={onClose}>{t('rte.cancel')}</Button>
        </div>
      }
    >
      <div className="space-y-3" data-testid="image-dialog">
        {error && (
          <p role="alert" className="rounded-md bg-ui-err-bg px-3 py-2 text-[13px] text-ui-err">
            {error}
          </p>
        )}
        <section>
          <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-ui-text-3">
            {t('rte.img.library')}
          </h3>
          {loading ? (
            <p className="text-xs text-ui-text-3">{t('rte.loading')}</p>
          ) : docs.length === 0 ? (
            <p className="text-[13px] text-ui-text-3">{t('rte.img.libraryEmpty')}</p>
          ) : (
            <ul
              className="grid max-h-44 grid-cols-3 gap-2 overflow-auto"
              role="listbox"
              aria-label={t('rte.img.library')}
            >
              {docs.map((d) => (
                <li key={d.id}>
                  <button
                    type="button"
                    role="option"
                    title={libraryFile(d, t).fileName}
                    aria-selected={picked === d.id}
                    onClick={() => {
                      setPicked(d.id)
                      setFile(null)
                    }}
                    data-testid="image-option"
                    className={`ui-focus flex h-24 w-full flex-col items-center justify-between rounded-md border p-1 text-[11px] ${picked === d.id ? 'border-ui-accent bg-ui-accent-soft' : 'border-ui-line hover:bg-ui-surface-2'}`}
                  >
                    {thumbs[d.id] ? (
                      <img src={thumbs[d.id]} alt="" className="h-16 w-full object-contain" />
                    ) : (
                      <span className="h-16 w-full" />
                    )}
                    <span className="w-full truncate text-ui-text-2">
                      {libraryFile(d, t).fileName || d.name}
                    </span>
                    <span
                      className={`text-[10px] font-semibold ${itemClearance && d.clearanceLevel > itemClearance ? 'text-ui-err' : 'text-ui-text-3'}`}
                      data-testid="image-option-level"
                    >
                      {clearanceDisplay(d.clearanceLevel ?? 1, t)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        {pickedDoc && itemClearance && pickedDoc.clearanceLevel > itemClearance && (
          <p
            role="status"
            data-testid="image-over"
            className="rounded-md bg-ui-warn-bg px-3 py-2 text-xs text-ui-warn"
          >
            {t('rte.img.over', {
              n: clearanceDisplay(pickedDoc.clearanceLevel, t),
              m: clearanceDisplay(itemClearance, t),
            })}
          </p>
        )}
        <section className="space-y-2 border-t border-ui-line pt-3">
          <h3 className="text-xs font-bold uppercase tracking-wide text-ui-text-3">
            {t('rte.img.upload')}
          </h3>
          <FileField
            accept=".png,.jpg,.jpeg,image/png,image/jpeg"
            ariaLabel={t('rte.img.upload')}
            testId="image-file"
            selectedFiles={file ? [file] : []}
            onChange={(e) => {
              setFile(e.target.files?.[0] || null)
              setPicked(null)
              // Kütüphaneden görsel seçildikten sonra aynı dosya yeniden seçilebilsin.
              e.target.value = ''
            }}
          />
          {file && !validFile && (
            <p role="alert" className="text-xs text-ui-err">
              {t('rte.img.badType')}
            </p>
          )}
          <p className="text-xs text-ui-text-3" data-testid="image-paste-hint">
            {t('rte.img.pasteHint')}
          </p>
        </section>
        <div className="grid grid-cols-2 gap-3 border-t border-ui-line pt-3">
          <label className="block text-xs font-semibold text-ui-text-2">
            {t('rte.img.alt')}
            <Input
              value={alt}
              onChange={(e) => setAlt(e.target.value)}
              maxLength={300}
              data-testid="image-alt"
            />
          </label>
          <div>
            <label className="block text-xs font-semibold text-ui-text-2">
              {t('rte.img.width')}
              <Input
                value={width}
                onChange={(e) => setWidth(e.target.value.replace(/\D/g, ''))}
                aria-describedby={widthHint}
                data-testid="image-width"
              />
            </label>
            <p id={widthHint} className="mt-1 text-xs text-ui-text-3">
              {t('rte.img.widthHint')}
            </p>
          </div>
        </div>
      </div>
    </Modal>
  )
}
