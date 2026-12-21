// ============================================================================
//  LevelNamesDialog.jsx — Seviye adlarını düzenler (1–10 seviye, her ad 1–30 karakter). Sıra
//  tutamaçtan sürüklenerek ya da Alt+↑/↓ ile değişir; yalnız son seviye kaldırılır.
//  Yalnız `tree.canManageLevels` iken çizilir.
// ============================================================================
import { useEffect, useId, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { documentMenus } from '../../i18n/documentMenus.js'
import Modal from '../../components/common/Modal.jsx'
import { Button, IconButton, Input } from '../../components/ui/index.js'
import { IconPlus, IconTrash } from '../../components/common/Icons.jsx'
import { errorText } from '../../utils/errors.js'

const MIN_LEVELS = 1
const MAX_LEVELS = 10
const MAX_LEVEL_NAME = 30

function reorder(list, from, to) {
  if (from === to || to < 0 || to >= list.length) return list
  const next = list.slice()
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  return next
}

export default function LevelNamesDialog({ tree, open, onClose }) {
  const { t } = useLang()
  const formId = useId()
  const [names, setNames] = useState([])
  const [initial, setInitial] = useState([])
  const [submitted, setSubmitted] = useState(false)
  const [blurred, setBlurred] = useState([])
  const [announcement, setAnnouncement] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [dragFrom, setDragFrom] = useState(null)
  const [dragOver, setDragOver] = useState(null)
  const inputs = useRef([])

  useEffect(() => {
    if (!open) return
    // Varsayılan adlar arayüz diliyle gelir (levelName çevirir); özel adlar olduğu gibi.
    const start = (tree.levels || []).map((_, i) => tree.levelName?.(i + 1) ?? tree.levels[i])
    setNames(start)
    setInitial(start)
    setSubmitted(false)
    setBlurred(start.map(() => false))
    setAnnouncement('')
    setBusy(false)
    setError('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  if (!tree.canManageLevels) return null

  const trimmed = names.map((n) => n.trim())
  const invalid = trimmed.map((n) => n.length < 1 || n.length > MAX_LEVEL_NAME)
  // Kaydederken ikinci geçişi, daha önce ise odağı kaybeden alanı işaretle.
  const keys = trimmed.map((n) => n.toLocaleLowerCase('tr-TR'))
  const duplicate = keys.map((key, i) => Boolean(key) && keys.indexOf(key) !== i)
  const anyInvalid = invalid.some(Boolean) || duplicate.some(Boolean)
  const dirty = names.length !== initial.length || names.some((n, i) => n !== initial[i])

  const save = async () => {
    if (busy) return
    setSubmitted(true)
    if (anyInvalid || names.length < MIN_LEVELS) {
      inputs.current[trimmed.findIndex((_, i) => invalid[i] || duplicate[i])]?.focus()
      return
    }
    setBusy(true)
    setError('')
    try {
      await tree.setLevels(trimmed, { inline: true })
      onClose?.()
    } catch (err) {
      setError(errorText(err, t, t('form.saveError')))
    } finally {
      setBusy(false)
    }
  }

  const move = (from, to, keyboard = false) => {
    if (from === to || to < 0 || to >= names.length) return
    setNames((list) => reorder(list, from, to))
    setBlurred((list) => reorder(list, from, to))
    if (keyboard) {
      setAnnouncement(
        t('ux262.c.moved', {
          position: to + 1,
          name: trimmed[from] || t('ptp.lv.level', { n: from + 1 }),
        }),
      )
    }
    requestAnimationFrame(() => inputs.current[to]?.focus())
  }

  return (
    <Modal
      persistent
      dirty={dirty}
      open={open}
      onClose={busy ? () => {} : onClose}
      title={t('ptp.lv.title')}
      maxWidth="max-w-md"
      footer={
        <>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            loading={busy}
            disabled={!dirty}
            data-testid="ptp-levels-save"
          >
            {t('ptp.lv.save')}
          </Button>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('form.cancel')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <p className="text-xs text-ui-text-2">{documentMenus(t('lang.code')).levelHint}</p>
        <div role="status" className="sr-only">
          {announcement}
        </div>
        <ol className="space-y-2">
          {names.map((name, i) => {
            const isLast = i === names.length - 1
            const repeated = keys[i] && keys.indexOf(keys[i]) !== keys.lastIndexOf(keys[i])
            const showErr = submitted ? invalid[i] || duplicate[i] : blurred[i] && repeated
            const errorId = `${formId}-error-${i}`
            return (
              <li
                key={i}
                data-testid={`ptp-level-row-${i}`}
                onDragOver={(e) => {
                  if (dragFrom == null) return
                  e.preventDefault()
                  setDragOver(i)
                }}
                onDrop={(e) => {
                  if (dragFrom == null) return
                  e.preventDefault()
                  move(dragFrom, i)
                  setDragFrom(null)
                  setDragOver(null)
                }}
                className={`rounded-md ${dragOver === i && dragFrom !== i ? 'bg-ui-accent-soft' : ''}`}
              >
                <div className="flex items-center gap-2">
                  <span
                    draggable={!busy}
                    title={t('ptp.lv.grip')}
                    aria-hidden="true"
                    data-testid={`ptp-level-grip-${i}`}
                    onDragStart={(e) => {
                      setDragFrom(i)
                      e.dataTransfer.effectAllowed = 'move'
                      e.dataTransfer.setData('text/plain', String(i))
                    }}
                    onDragEnd={() => {
                      setDragFrom(null)
                      setDragOver(null)
                    }}
                    className="flex h-6 w-5 shrink-0 cursor-grab select-none items-center justify-center text-ui-text-3"
                  >
                    ⋮⋮
                  </span>
                  <span className="w-16 shrink-0 text-xs font-semibold text-ui-text-2">
                    {t('ptp.lv.level', { n: i + 1 })}
                  </span>
                  <Input
                    ref={(el) => {
                      inputs.current[i] = el
                    }}
                    value={name}
                    maxLength={MAX_LEVEL_NAME}
                    disabled={busy}
                    aria-label={t('ptp.lv.nameAria', { n: i + 1 })}
                    aria-invalid={showErr ? true : undefined}
                    aria-describedby={showErr ? errorId : undefined}
                    onBlur={() => {
                      if (repeated) setBlurred((list) => list.map((v, k) => k === i || v))
                    }}
                    onChange={(e) =>
                      setNames((l) => l.map((v, k) => (k === i ? e.target.value : v)))
                    }
                    onKeyDown={(e) => {
                      if (e.altKey && e.key === 'ArrowUp') {
                        e.preventDefault()
                        move(i, i - 1, true)
                      } else if (e.altKey && e.key === 'ArrowDown') {
                        e.preventDefault()
                        move(i, i + 1, true)
                      }
                    }}
                    className="min-w-0 flex-1"
                  />
                  <span className="inline-flex w-8 shrink-0 justify-center">
                    {isLast && names.length > MIN_LEVELS && (
                      <IconButton
                        label={t('ptp.lv.remove')}
                        size="sm"
                        disabled={busy}
                        onClick={() => {
                          setNames((l) => l.slice(0, -1))
                          setBlurred((l) => l.slice(0, -1))
                        }}
                      >
                        <IconTrash size={14} />
                      </IconButton>
                    )}
                  </span>
                </div>
                {showErr && (
                  <p
                    id={errorId}
                    role="alert"
                    className="ml-[6.25rem] mt-1 text-xs font-medium text-ui-err"
                  >
                    {invalid[i] ? t('ptp.lv.errEmpty') : t('ptp.lv.errDuplicate')}
                  </p>
                )}
              </li>
            )
          })}
        </ol>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            disabled={busy || names.length >= MAX_LEVELS}
            title={names.length >= MAX_LEVELS ? t('ptp.lv.max') : undefined}
            onClick={() => {
              const at = names.length
              setNames((l) => [...l, ''])
              setBlurred((l) => [...l, false])
              requestAnimationFrame(() => inputs.current[at]?.focus())
            }}
          >
            <IconPlus size={14} />
            {t('ptp.lv.add')}
          </Button>
        </div>
        {error && (
          <p role="alert" className="text-xs font-medium text-ui-err">
            {error}
          </p>
        )}
      </form>
    </Modal>
  )
}
