// ============================================================================
//  SearchSelect.jsx — Yerel <select> yerine geçen ortak aranabilir seçim. Modern temada 10'dan çok
//  seçenek varsa yazarak bulunan bir kutu (combobox) gösterir; yerel <select> altta gizli kalır ve
//  değer, form gönderimi, zorunluluk, data-testid ve onChange onunla yürür. Klasik temada ya da az
//  seçenekte düz <select> çizilir.
// ============================================================================
import { forwardRef, useCallback, useId, useLayoutEffect, useRef, useState } from 'react'
import { useLangOptional } from '../../context/LanguageContext.jsx'
import { translate } from '../../i18n/translate.js'
import useViewportPopup from '../../hooks/useViewportPopup.js'
import useImeKeyDown from '../../hooks/useImeKeyDown.js'
import { useThemeTraits } from '../../utils/themeTraits.js'
import { foldForSearch } from '../../utils/search.js'
import './searchSelect.css'

const THRESHOLD = 10
const LIMIT = 50

const readOptions = (select) =>
  Array.from(select.options, (o) => ({
    value: o.value,
    label: o.textContent,
    disabled: o.disabled || o.parentElement?.disabled === true,
  }))

const SearchSelect = forwardRef(function SearchSelect(
  { children, className = '', id, autoFocus, onKeyDown, onBlur, ...props },
  outer,
) {
  const t = useLangOptional()?.t || translate
  const { glass } = useThemeTraits()
  const listId = useId()
  const select = useRef(null)
  const input = useRef(null)
  const list = useRef(null)
  const [state, setState] = useState({ key: '', options: [], value: '' })
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState(null)
  const [active, setActive] = useState(0)

  const setSelect = useCallback(
    (node) => {
      select.current = node
      if (typeof outer === 'function') outer(node)
      else if (outer) outer.current = node
    },
    [outer],
  )

  // Seçenekler çocuk olarak gelir: her çizimde yerel seçimden okunur, değişmediyse durum aynı kalır.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const node = select.current
    if (!node || !glass) return
    const options = readOptions(node)
    const key = JSON.stringify([node.value, options])
    setState((old) => (old.key === key ? old : { key, options, value: node.value }))
  })

  const search =
    glass && !props.multiple && state.options.filter((o) => o.value !== '').length > THRESHOLD
  const shown = search && open && !props.disabled

  const needle = foldForSearch((query || '').trim())
  const found = shown
    ? state.options.filter((o) => !needle || foldForSearch(o.label).includes(needle))
    : []
  const rows = found.slice(0, LIMIT)
  const current = state.options.find((o) => o.value === state.value)
  const empty = state.options.find((o) => o.value === '')
  const text = query ?? (state.value !== '' ? current?.label || '' : '')

  useViewportPopup(shown, input, list, { align: 'start', minWidth: input.current?.offsetWidth })

  useLayoutEffect(() => {
    if (shown) list.current?.children[active]?.scrollIntoView?.({ block: 'nearest' })
  }, [shown, active])

  const close = () => {
    setOpen(false)
    setQuery(null)
  }
  const show = () => {
    if (props.disabled || open) return
    const at = state.options.findIndex((o) => o.value === state.value)
    setActive(at >= 0 && at < LIMIT ? at : 0)
    setOpen(true)
  }
  const pick = (option) => {
    if (!option || option.disabled) return
    const node = select.current
    if (node.value !== option.value) {
      node.value = option.value
      node.dispatchEvent(new Event('change', { bubbles: true }))
    }
    close()
  }

  const keys = useImeKeyDown((e) => {
    onKeyDown?.(e)
    if (e.defaultPrevented) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!shown) show()
      else if (rows.length)
        setActive((i) => (i + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length)
    } else if (e.key === 'Enter' && shown) {
      e.preventDefault()
      pick(rows[active])
    } else if (e.key === 'Escape' && shown) {
      // Yalnız liste kapanır; altındaki pencere açık kalır.
      e.preventDefault()
      e.stopPropagation()
      close()
    }
  })

  return (
    <>
      {search && (
        <input
          {...keys}
          ref={input}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={shown}
          aria-controls={shown ? listId : undefined}
          aria-activedescendant={shown && rows[active] ? `${listId}-${active}` : undefined}
          aria-label={props['aria-label']}
          aria-labelledby={props['aria-labelledby']}
          aria-describedby={props['aria-describedby']}
          aria-invalid={props['aria-invalid']}
          aria-required={props.required || undefined}
          autoComplete="off"
          autoFocus={autoFocus}
          id={id}
          className={className}
          title={props.title}
          disabled={props.disabled}
          placeholder={empty?.label}
          value={text}
          onChange={(e) => {
            setQuery(e.target.value)
            setActive(0)
            setOpen(true)
          }}
          onFocus={props.onFocus}
          onMouseEnter={props.onMouseEnter}
          onMouseLeave={props.onMouseLeave}
          onClick={(e) => {
            e.target.select()
            show()
          }}
          onBlur={(e) => {
            close()
            onBlur?.(e)
          }}
        />
      )}
      <select
        {...props}
        ref={setSelect}
        id={search ? undefined : id}
        className={search ? 'gx-search-select-value' : className || undefined}
        autoFocus={search ? undefined : autoFocus}
        tabIndex={search ? -1 : props.tabIndex}
        aria-hidden={search || undefined}
        onFocus={search ? () => input.current?.focus() : props.onFocus}
        onKeyDown={search ? undefined : onKeyDown}
        onBlur={search ? undefined : onBlur}
      >
        {children}
      </select>
      {shown && (
        <span
          ref={list}
          id={listId}
          role="listbox"
          className="gx-search-list"
          onPointerDown={(e) => e.preventDefault()}
          onClick={(e) => e.preventDefault()}
        >
          {rows.map((option, i) => (
            <span
              key={option.value}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              aria-disabled={option.disabled || undefined}
              data-current={option.value === state.value || undefined}
              onPointerDown={() => pick(option)}
            >
              {option.label}
            </span>
          ))}
          {!rows.length && <span role="status">{t('ux262.c.noMatch')}</span>}
        </span>
      )}
    </>
  )
})

export default SearchSelect
