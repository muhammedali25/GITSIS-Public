import { useLayoutEffect, useRef } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import FlowNumber from '../../overview/FlowNumber.jsx'
import { prefersReducedMotion, subscribeMotion } from '../../../utils/motion.js'
import './versionMotion.css'

// Mark each changed fragment on first sight, including changes below the fold.
// NumberFlow keeps its own visibility and motion handling.
export function useDeltaMotion(data, append = false) {
  const root = useRef(null)
  const seen = useRef(new WeakSet())
  useLayoutEffect(() => {
    if (!append) seen.current = new WeakSet()
    if (!root.current || !data) return
    const rootNode = root.current
    const panel = rootNode.closest('details')
    const elements = new Set()
    let observer
    const clear = () => {
      observer?.disconnect()
      observer = null
      for (const el of elements) el.classList.remove('gs-diff-enter')
      elements.clear()
    }
    const reveal = () => {
      clear()
      if (prefersReducedMotion() || document.hidden || rootNode.closest('details:not([open])'))
        return
      const candidates = Array.from(rootNode.querySelectorAll('.gs-diff-piece')).filter(
        (piece) => !seen.current.has(piece),
      )
      if (!candidates.length) return
      const enter = (piece) => {
        seen.current.add(piece)
        elements.add(piece)
        piece.classList.add('gs-diff-enter')
      }
      if (typeof IntersectionObserver !== 'undefined') {
        // A fully visible paragraph or attribute row needs only one observation.
        // At the viewport edge keep first-sight timing for each changed word.
        const rows = new Map()
        observer = new IntersectionObserver((entries, source) => {
          if (source !== observer || document.hidden || prefersReducedMotion()) return
          for (const { target, isIntersecting, intersectionRatio } of entries) {
            if (!isIntersecting) continue
            source.unobserve(target)
            const pieces = rows.get(target)
            if (!pieces) {
              enter(target)
              continue
            }
            rows.delete(target)
            if (intersectionRatio === 1) {
              pieces.forEach(enter)
            } else {
              for (const piece of pieces) source.observe(piece)
            }
          }
        })
        for (const piece of candidates) {
          const row = piece.parentElement
          if (!row?.matches('p, li')) {
            observer.observe(piece)
            continue
          }
          if (!rows.has(row)) rows.set(row, [])
          rows.get(row).push(piece)
        }
        for (const [row, pieces] of rows) {
          if (pieces.length === 1) {
            rows.delete(row)
            observer.observe(pieces[0])
          } else observer.observe(row)
        }
      } else candidates.forEach(enter)
    }
    // Hiding the reader pauses observation; reopening only picks up unseen
    // fragments. Appending a page must not flash already-read paragraphs.
    const unsubscribe = subscribeMotion(reveal)
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    media?.addEventListener?.('change', reveal)
    document.addEventListener('visibilitychange', reveal)
    panel?.addEventListener('toggle', reveal)
    reveal()
    return () => {
      unsubscribe()
      media?.removeEventListener?.('change', reveal)
      document.removeEventListener('visibilitychange', reveal)
      panel?.removeEventListener('toggle', reveal)
      clear()
    }
  }, [data, append])
  return root
}

// Accept only complete decimal values. Do the subtraction in scaled integers.
const numeric = /^-?(?:0|[1-9]\d{0,11})(?:[.,]\d{1,6})?$/
function difference(before, after) {
  const a = before.split(/[.,]/)
  const b = after.split(/[.,]/)
  const places = Math.max(a[1]?.length || 0, b[1]?.length || 0)
  const units = ([whole, fraction = '']) => Number(whole + fraction.padEnd(places, '0'))
  const from = units(a)
  const to = units(b)
  if (![from, to, to - from].every(Number.isSafeInteger) || from === to) return null
  const sign = to > from ? '+' : '−'
  const digits = String(Math.abs(to - from)).padStart(places + 1, '0')
  const integer = digits.slice(0, digits.length - places)
  const fraction = digits.slice(digits.length - places).replace(/0+$/, '')
  return { fromWhole: a[0].length, toWhole: b[0].length, sign, integer, fraction }
}

function Digits({ before, after, change }) {
  const { lang } = useLang()
  const { fromWhole, toWhole, sign, integer, fraction } = change
  // The lightweight fallback rolls only equal-width strings.
  const roll =
    fromWhole === toWhole &&
    before.length === after.length &&
    before.startsWith('-') === after.startsWith('-')
  const amount = sign + integer + (fraction ? (lang === 'en' ? '.' : ',') + fraction : '')
  const label = (lang === 'en' ? 'Difference ' : 'Fark ') + amount
  const places = after.split(/[.,]/)[1]?.length || 0
  const locale = after.includes(',') ? 'tr' : 'en'
  const value = Number(after.replace(',', '.'))
  const priorValue = Number(before.replace(',', '.'))
  const format = {
    useGrouping: false,
    minimumFractionDigits: places,
    maximumFractionDigits: places,
  }
  const formatter = new Intl.NumberFormat(locale, format)
  const exact = formatter.format(value) === after && formatter.format(priorValue) === before
  return (
    <span className="gs-number" data-direction={sign === '+' ? 'up' : 'down'} data-roll={roll}>
      <span
        className="gs-number-value"
        style={{ minWidth: Math.max(before.length, after.length) + 'ch', textAlign: 'right' }}
      >
        <FlowNumber
          key={before + '/' + after}
          text={after}
          from={priorValue}
          value={exact ? value : null}
          format={format}
          locale={locale}
        >
          {Array.from(after, (digit, i) => {
            // Align at the decimal point, even when a sign or a place appears.
            const prior = before[i + fromWhole - toWhole]
            if (!/\d/.test(digit) || prior === digit) return digit
            return (
              <span className="gs-digit" key={i}>
                <span className="gs-digit-face">
                  {roll && /\d/.test(prior) && <span aria-hidden="true" data-gs-previous={prior} />}
                  {digit}
                </span>
              </span>
            )
          })}
        </FlowNumber>
      </span>
      <span role="img" aria-label={label} title={label} data-gs-amount={amount} />
    </span>
  )
}

export function changedValue(before, after) {
  if (!numeric.test(before) || !numeric.test(after)) return after
  const a = String(before)
  const b = String(after)
  // A single thousands separator in prose is ambiguous in a bilingual document.
  if ([a, b].some((value) => /^-?[1-9]\d{0,2}[.,]\d{3}$/.test(value))) return after
  const change = difference(a, b)
  return change ? <Digits before={a} after={b} change={change} /> : after
}

// Dotted release identifiers are labels, not decimal measurements.
export function changedVersion(before, after) {
  return /^\d+$/.test(before) && /^\d+$/.test(after) ? changedValue(before, after) : after
}

export const isReferenceField = (field) =>
  /(?:Ids?|Ref|Code|Version)$/.test(field) ||
  /(?:^|[_.-])(?:ids?|refs?|code|version|version_?label|clause_?no|build)$/i.test(field)

// Don't compute a difference from fragments of dates, identifiers or decimal numbers.
export function insertedValue(ops, i) {
  const value = ops[i].text
  if (!numeric.test(value)) return value
  const j = ops[i - 1]?.op === 'del' ? i - 1 : i + 1
  if (ops[j]?.op !== 'del') return value
  const preceding = ops[Math.min(i, j) - 1]
  const following = ops[Math.max(i, j) + 1]
  if ((preceding && preceding.op !== 'eq') || (following && following.op !== 'eq')) return value
  const prefix = preceding?.text || ''
  const suffix = following?.text || ''
  // A space, NBSP or narrow NBSP can separate groups of thousands. A diff
  // may contain just one group, which is not a standalone measurement.
  if (/\d[ \u00a0\u202f]$/.test(prefix) || /^[ \u00a0\u202f]\d{3}(?!\d)/.test(suffix)) return value
  if (/(?:^|\s)(?:ID|REQ|TC|REF|UUID|v|Sürüm|Version)(?:\s*[:#])?\s+$/iu.test(prefix)) return value
  if ((prefix && !/[\s(]$/.test(prefix)) || (suffix && !/^(?:[\s)%]|[.,!?](?:\s|$))/.test(suffix)))
    return value
  return changedValue(ops[j].text, value)
}
