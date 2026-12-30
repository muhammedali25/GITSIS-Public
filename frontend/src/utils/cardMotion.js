// ============================================================================
//  cardMotion.js — Harita kartlarının camlı temadaki iki hareketi (DESIGN_SYSTEM.md §9.4):
//  katlı çerçevenin kapağına bırakılan kart kapağın içine süzülür; çerçeve açılınca yana çekilen
//  kart zıplamaz, kayar. Kartın gerçek yeri hemen yazılır; hareket yalnız görüntüdür.
// ============================================================================
import { motionDuration } from './motionTempo.js'
import { useLayoutEffect, useRef } from 'react'
import { spring } from './glassMotion.js'
import { canMove } from './navigationMotion.js'
import { themeTraits } from './themeTraits.js'

const live = () => themeTraits().glass && canMove()
const nodeOf = (el) => el?.closest('.dm-node') || el

/** Kartların kopyası kapağın ortasına küçülerek girer. */
export function diveIntoDeck(cards, deck) {
  if (!live() || !deck) return
  const to = deck.getBoundingClientRect()
  for (const card of cards.map(nodeOf)) {
    const from = card?.getBoundingClientRect()
    if (!from?.width || !card.offsetWidth) continue
    const scale = from.width / card.offsetWidth
    const ghost = card.cloneNode(true)
    for (const el of [ghost, ...ghost.querySelectorAll('*')])
      for (const name of ['id', 'data-testid', 'data-node-id', 'data-dragging'])
        el.removeAttribute(name)
    ghost.setAttribute('aria-hidden', 'true')
    ghost.setAttribute('inert', '')
    Object.assign(ghost.style, {
      position: 'fixed',
      left: '0px',
      top: '0px',
      zIndex: 40,
      transformOrigin: '0 0',
      transition: 'none',
    })
    document.body.append(ghost)
    const small = scale * 0.3
    const place = (x, y, k) => `translate(${x}px, ${y}px) scale(${k})`
    const end = place(
      to.left + (to.width - card.offsetWidth * small) / 2,
      to.top + (to.height - card.offsetHeight * small) / 2,
      small,
    )
    const run = ghost.animate(
      [
        { transform: place(from.left, from.top, scale), opacity: 1 },
        { opacity: 0.9, offset: 0.65 },
        { transform: end, opacity: 0 },
      ],
      { duration: motionDuration(340), easing: 'cubic-bezier(0.3, 0, 0.1, 1)', fill: 'both' },
    )
    run.onfinish = run.oncancel = () => ghost.remove()
  }
  deck
    .querySelector('.dm-deck-face')
    ?.animate([{ scale: 1.07 }, { scale: 0.97, offset: 0.55 }, { scale: 1 }], {
      duration: motionDuration(460),
      easing: 'ease-out',
    })
}

/** `folded` değişince yeri değişen kartlar eski yerlerinden kayar; bağları bu sırada solar. */
export function useCardSlide(cards, positions, folded) {
  const last = useRef({ positions, folded })
  useLayoutEffect(() => {
    const before = last.current
    last.current = { positions, folded }
    if (before.folded === folded || !live()) return
    let layer = null
    for (const [id, to] of positions) {
      const from = before.positions.get(id)
      const card = nodeOf(cards.current.get(id))
      if (!from || !card || (from.x === to.x && from.y === to.y)) continue
      card.animate([{ translate: `${from.x - to.x}px ${from.y - to.y}px` }, { translate: '0 0' }], {
        duration: motionDuration(440),
        easing: spring('--ui-spring-soft'),
      })
      layer ??= card.parentElement
    }
    layer
      ?.querySelector('.dm-edges')
      ?.animate([{ opacity: 0 }, { opacity: 0, offset: 0.45 }, { opacity: 1 }], motionDuration(460))
  }, [cards, positions, folded])
}
