import { LiveCommentInput } from '../spec/LiveComments.jsx'
// ============================================================================
//  MentionTextarea.jsx — `@` ile anma otomatik tamamlaması. Aday listesi
//  GET /mentionable (yalnız öğeyi görebilen aktif üyeler) ile gelir; klavyeyle
//  gezilir (↑ ↓ Enter/Tab seçer, Esc kapatır). Seçilen kullanıcılar metne `@Ad`
//  olarak yazılır, kimlikleri `mentions` dizisinde `onChange(text, mentions)` ile
//  iletilir (metindeki @ad yalnız görünümdür). Anılan kişi metinden silinirse
//  mentions'tan da düşer. Listede olmayan kişi anılamaz (sunucu da reddeder).
// ============================================================================
import { useEffect, useId, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import useViewportPopup from '../../hooks/useViewportPopup.js'
import { roleDisplayName } from '../../utils/roles.js'
import { listMentionable } from '../../services/discussionService.js'

const TRIGGER = /(?:^|\s)@([^\s@]{0,30})$/

/** İmleçten önceki metinde etkin `@sorgu`yu bulur: { q, from } | null. */
export function activeMention(text, caret) {
  const before = text.slice(0, caret)
  const m = TRIGGER.exec(before)
  if (!m) return null
  return { q: m[1], from: before.length - m[1].length - 1 }
}

/** Metinde hâlâ geçen anılanların kimlikleri. */
export function mentionsStillPresent(text, picked) {
  return picked.filter((p) => text.includes(`@${p.name}`)).map((p) => p)
}

export default function MentionTextarea({
  value,
  onChange,
  picked = [],
  projectId,
  entityType,
  entityId,
  rows = 3,
  placeholder,
  disabled,
  maxLength = 5000,
  testId = 'mention-input',
  ariaLabel,
  onSubmit,
  actionScope,
  audience,
}) {
  const { t } = useLang()
  const ref = useRef(null)
  const list = useRef(null)
  const listId = useId()
  const [cands, setCands] = useState([])
  const [active, setActive] = useState(0)
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState(null)
  const seq = useRef(0)

  const update = (text, caret) => {
    const m = activeMention(text, caret)
    setAt(m)
    if (!m) {
      setOpen(false)
      return
    }
    setOpen(true)
  }

  useEffect(() => {
    if (!open || !at || !projectId || !entityType || !entityId) return undefined
    const mine = ++seq.current
    const scope = actionScope?.()
    const timer = setTimeout(async () => {
      try {
        const res = await listMentionable(
          projectId,
          { entityType, entityId, q: at.q },
          ...(scope ? [scope] : []),
        )
        if (mine === seq.current && !scope?.signal.aborted) {
          setCands(res?.data || [])
          setActive(0)
        }
      } catch {
        if (mine === seq.current && !scope?.signal.aborted) setCands([])
      }
    }, 120)
    return () => clearTimeout(timer)
  }, [open, at?.q, projectId, entityType, entityId, actionScope]) // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (u) => {
    if (!at) return
    const el = ref.current
    const caret = el?.selectionStart ?? value.length
    const next = `${value.slice(0, at.from)}@${u.name} ${value.slice(caret)}`
    const nextPicked = picked.some((p) => p.userId === u.userId)
      ? picked
      : [...picked, { userId: u.userId, name: u.name }]
    onChange(next, nextPicked)
    setOpen(false)
    setCands([])
    requestAnimationFrame(() => {
      const pos = at.from + u.name.length + 2
      el?.focus()
      el?.setSelectionRange?.(pos, pos)
    })
  }

  const onKeyDown = (e) => {
    if (open && cands.length) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setActive((a) => (a + 1) % cands.length)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setActive((a) => (a - 1 + cands.length) % cands.length)
        return
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        choose(cands[active])
        return
      }
    }
    if (open && e.key === 'Escape') {
      e.stopPropagation()
      setOpen(false)
      return
    }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && onSubmit) {
      e.preventDefault()
      onSubmit()
    }
  }

  const expanded = open && cands.length > 0
  useViewportPopup(expanded, ref, list, { align: 'start' })
  return (
    <div className="relative">
      <LiveCommentInput
        data-presence-comment={entityId}
        audience={audience}
        ref={ref}
        value={value}
        rows={rows}
        maxLength={maxLength}
        disabled={disabled}
        placeholder={placeholder}
        aria-label={ariaLabel}
        role="combobox"
        aria-expanded={expanded}
        aria-controls={expanded ? listId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={expanded ? `${listId}-${active}` : undefined}
        data-testid={testId}
        onChange={(e) => {
          const text = e.target.value
          onChange(text, mentionsStillPresent(text, picked))
          update(text, e.target.selectionStart)
        }}
        onKeyDown={onKeyDown}
        onKeyUp={(e) => {
          if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key))
            update(value, e.target.selectionStart)
        }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        className="ui-focus w-full resize-y rounded-md border border-ui-field bg-ui-surface p-2 text-[13px] text-ui-text placeholder:text-ui-text-3 disabled:opacity-60"
      />
      {expanded && (
        <ul
          ref={list}
          id={listId}
          style={{ width: ref.current?.offsetWidth }}
          role="listbox"
          aria-label={t('review.mention.list')}
          data-testid="mention-list"
          className="fixed z-40 !max-h-48 overflow-y-auto rounded-md border border-ui-line bg-ui-surface py-1 shadow-e2"
        >
          {cands.map((u, i) => (
            <li
              key={u.userId}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              data-testid={`mention-option-${u.username}`}
              onMouseDown={(e) => {
                e.preventDefault()
                choose(u)
              }}
              onMouseEnter={() => setActive(i)}
              className={`flex cursor-pointer items-baseline gap-2 px-2.5 py-1.5 text-[13px] ${
                i === active ? 'bg-ui-accent-soft text-ui-accent-soft-fg' : 'text-ui-text'
              }`}
            >
              <span className="font-semibold">{u.name}</span>
              <span className="text-xs text-ui-text-3">@{u.username}</span>
              {u.roleName && (
                <span className="ml-auto text-[11px] text-ui-text-3">
                  {roleDisplayName(u.roleKey, u.roleName, t)}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
