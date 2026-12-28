// ============================================================================
//  ViewMenu.jsx — "Görünümler" menüsü. Liste, Bağlantı Tablosu ve Genel Bakış aynı menüyü kullanır.
//  Seçim kutusunun yanında durur. Kaydetme, ad değiştirme ve silme yalnız buradadır.
//    selected   { id, name, scope, isDefault } ya da null
//    dirty      seçili görünümde kaydedilmemiş fark var
//    canEdit    seçili görünüm değiştirilebilir
//    canShare   kaydetme penceresinde "Projeyle paylaş" sunulur
//    names      aynı ad denetimi için görünüm adları
//    note       kaydetme penceresindeki açıklama
//    extraItems sayfanın görünümle ilgili kendi satırları (ör. bağlantıyı kopyala)
//    compact    dar yerde düğme yalnız simgedir
//  onRename, onMakeDefault ve onDelete verilmezse satırı çizilmez. İşlevler söz döndürebilir.
//  Hata olursa pencere açık kalır.
// ============================================================================
import { BAR_ICONS } from './actionIcons.js'
import { windowTitle } from '../../utils/uiHeading.js'
import { IconBookmark } from './glyphs.jsx'
import { useId, useState } from 'react'
import Modal from './Modal.jsx'
import { IconCheck, IconCheckCircle, IconChevron, IconEdit, IconPlus, IconTrash } from './Icons.jsx'
import Menu from '../ui/Menu.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { foldForSearch } from '../../utils/search.js'

const MAX_NAME = 80
const sameName = (a, b) => foldForSearch(a.trim()) === foldForSearch(b.trim())

function copyName(name, names) {
  const original = name.trim()
  const suffix = /^(.+) \((\d+)\)$/.exec(original)
  const numbered = suffix && Number.isSafeInteger(Number(suffix[2]) + names.length + 1)
  const base = numbered ? suffix[1].trimEnd() : original
  let n = numbered ? Math.max(2, Number(suffix[2]) + 1) : 2
  while (names.some((taken) => sameName(taken, `${base} (${n})`))) n++
  return `${base} (${n})`
}

export default function ViewMenu({
  className = '',
  selected = null,
  dirty = false,
  canEdit = false,
  canShare = false,
  names = [],
  note,
  extraItems = [],
  compact = false,
  onSaveAs,
  onSave,
  onRename,
  onMakeDefault,
  onDelete,
}) {
  const { t } = useLang()
  const formId = useId()
  const errorId = useId()
  const [mode, setMode] = useState(null) // 'saveAs' | 'rename' | 'delete'
  const [name, setName] = useState('')
  const [share, setShare] = useState(false)
  const [asDefault, setAsDefault] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const run = async (action) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
      setMode(null)
    } catch (e) {
      setError(e?.message || t('sv.error'))
    } finally {
      setBusy(false)
    }
  }
  const openWindow = (next) => {
    setName(next === 'rename' ? selected.name : selected ? copyName(selected.name, names) : '')
    setShare(false)
    setAsDefault(false)
    setError('')
    setMode(next)
  }
  const submit = (event) => {
    event.preventDefault()
    const value = name.trim()
    const others = mode === 'rename' ? names.filter((n) => n !== selected?.name) : names
    if (!value) return setError(t('sv.nameEmpty'))
    if (others.some((taken) => sameName(taken, value))) return setError(t('sv.nameTaken'))
    if (mode === 'rename') return run(() => onRename(value))
    return run(() => onSaveAs(value, { scope: share ? 'project' : 'user', isDefault: asDefault }))
  }

  const editable = Boolean(selected && canEdit)
  const items = [
    {
      key: 'saveAs',
      label: t('sv.saveAs'),
      icon: <IconPlus size={14} />,
      onSelect: () => openWindow('saveAs'),
      testId: 'view-save-as',
    },
    {
      key: 'save',
      label: t('sv.save'),
      icon: <IconCheck size={14} />,
      hidden: !editable,
      disabled: !dirty || busy,
      onSelect: () => run(onSave),
      testId: 'view-save',
    },
    {
      key: 'rename',
      label: t('sv.rename'),
      icon: <IconEdit size={14} />,
      hidden: !editable || !onRename,
      onSelect: () => openWindow('rename'),
      testId: 'view-rename',
    },
    {
      key: 'makeDefault',
      label: t('sv.makeDefault'),
      icon: <IconCheckCircle size={14} />,
      hidden: !selected || !onMakeDefault,
      disabled: Boolean(selected?.isDefault) || busy,
      onSelect: () => run(onMakeDefault),
      testId: 'view-make-default',
    },
    ...extraItems,
    {
      key: 'delete',
      label: t('sv.delete'),
      icon: <IconTrash size={14} />,
      hidden: !editable || !onDelete,
      separatorBefore: true,
      danger: true,
      onSelect: () => openWindow('delete'),
      testId: 'view-delete',
    },
  ]
  const check = 'flex items-center gap-2 text-sm text-ui-text-2'
  const alert = error && (
    <p id={errorId} role="alert" className="text-sm text-ui-err">
      {error}
    </p>
  )

  return (
    <>
      <Menu
        label={t('sv.menu')}
        tooltip={compact}
        items={items}
        triggerClassName={
          compact
            ? 'btn-secondary h-8 w-8 rounded-md p-0'
            : `btn-secondary !py-1.5 ${className || 'text-sm'}`
        }
        buttonProps={{ 'data-testid': 'view-menu', 'data-icon-only': '' }}
        trigger={
          compact ? (
            <IconBookmark size={16} />
          ) : (
            <>
              <BAR_ICONS.views size={16} />
              {t('sv.menu')} <IconChevron size={13} className="rotate-90" aria-hidden="true" />
            </>
          )
        }
      />
      {!mode && alert}
      <Modal
        open={mode === 'saveAs' || mode === 'rename'}
        onClose={busy ? () => {} : () => setMode(null)}
        title={t(mode === 'rename' ? 'sv.renameAsk' : 'sv.saveTitle')}
        subtitle={mode === 'rename' ? undefined : t('sv.saveSub')}
        maxWidth="max-w-md"
        persistent
        footer={
          <>
            <button
              type="submit"
              form={formId}
              className="btn-primary"
              disabled={busy}
              data-testid="view-save-confirm"
            >
              {t('sv.confirm')}
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={() => setMode(null)}
            >
              {t('form.cancel')}
            </button>
          </>
        }
      >
        <form id={formId} onSubmit={submit} className="space-y-3" noValidate>
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ui-text-2">{t('sv.name')}</span>
            <input
              className="input"
              value={name}
              maxLength={MAX_NAME}
              aria-invalid={Boolean(error) || undefined}
              aria-describedby={error ? errorId : undefined}
              onChange={(e) => {
                setName(e.target.value)
                setError('')
              }}
              placeholder={t('sv.namePh')}
              data-testid="view-name"
            />
          </label>
          {mode === 'saveAs' && canShare && (
            <label className={check}>
              <input
                type="checkbox"
                checked={share}
                onChange={(e) => setShare(e.target.checked)}
                data-testid="view-scope"
              />
              {t('sv.share')}
            </label>
          )}
          {mode === 'saveAs' && onMakeDefault && (
            <label className={check}>
              <input
                type="checkbox"
                checked={asDefault}
                onChange={(e) => setAsDefault(e.target.checked)}
                data-testid="view-default-check"
              />
              {t('sv.makeDefault')}
            </label>
          )}
          {mode === 'saveAs' && note && <p className="text-sm text-ui-text-3">{note}</p>}
          {alert}
        </form>
      </Modal>
      <Modal
        open={mode === 'delete'}
        onClose={busy ? () => {} : () => setMode(null)}
        title={windowTitle(t('sv.deleteWindow'))}
        maxWidth="max-w-md"
        persistent
        footer={
          <>
            <button
              type="button"
              className="btn-danger"
              disabled={busy}
              onClick={() => run(onDelete)}
              data-testid="view-delete-confirm"
            >
              {t('sv.deleteConfirm')}
            </button>
            <button
              type="button"
              className="btn-secondary"
              data-modal-initial-focus=""
              disabled={busy}
              onClick={() => setMode(null)}
            >
              {t('form.cancel')}
            </button>
          </>
        }
      >
        <p className="text-sm text-ui-text">{t('sv.deleteAsk', { name: selected?.name || '' })}</p>
        {alert}
      </Modal>
    </>
  )
}
