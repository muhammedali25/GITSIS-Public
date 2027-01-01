import { motionDuration, sure } from '../../utils/motionTempo.js'
import { Component } from 'react'
import { flyMarker, motionOff, visibleBox } from '../spec/liveEffects.js'
import './discussionEffects.css'

// The source can disappear in the same commit that confirms resolution.
// Measure it just before that commit. Neither a click nor a vanishing row is proof.
export default class ResolutionMotion extends Component {
  getSnapshotBeforeUpdate(previous) {
    const { rows, scope, root, isClosed } = this.props
    if (!root.current || scope !== previous.scope || rows === previous.rows || !rows.length)
      return null
    const open = new Set(previous.rows.filter((row) => !isClosed(row)).map((row) => row.id))
    const closed = new Map(
      rows
        .filter((row) => isClosed(row) && open.has(row.id))
        .map((row) => [String(row.id), row.id]),
    )
    if (!closed.size) return null
    // Tek yenilemede birden çok yorum çözülebilir. Süzgeç dışında kalan ilk
    // eşleşme, odaktaki veya ekranda görünen yorumu gölgelememeli.
    const cards = Array.from(root.current.querySelectorAll('[data-resolution-source]')).filter(
      (el) => closed.has(el.dataset.resolutionSource) && !el.closest('[hidden]'),
    )
    const focused = cards.findIndex((el) => el.contains(document.activeElement))
    if (focused > 0) cards.unshift(...cards.splice(focused, 1))
    let source = focused >= 0 ? cards[0] : null
    let box = null
    if (!motionOff()) {
      for (const card of cards) {
        box = visibleBox(card) || visibleBox(card.querySelector('[data-resolution-action]'))
        if (box) {
          source = card
          break
        }
      }
    }
    if (!source) return null
    return {
      id: closed.get(source.dataset.resolutionSource),
      box,
      focused: focused >= 0,
      last: !rows.some((row) => !isClosed(row)),
    }
  }

  componentDidUpdate(previous, _state, snapshot) {
    const { scope, rows, isClosed } = this.props
    if (this.clear) {
      const stillClosed =
        rows === previous.rows || rows.some((row) => row.id === this.resolvedId && isClosed(row))
      if (scope !== previous.scope || !stillClosed) this.clear()
    }
    if (!snapshot) return
    const replay = Boolean(this.clear)
    this.clear?.()
    const target = this.props.target.current
    if (!target) return
    if (snapshot.focused && document.activeElement === document.body)
      target.focus({ preventScroll: true })
    if (!snapshot.box || motionOff()) return
    const destination = visibleBox(target)
    const effect = snapshot.last ? 'gs-final-resolution' : 'gs-resolution'
    const clear = () => {
      if (this.clear !== clear) return
      clearTimeout(timer)
      target.classList.remove(effect)
      remove?.()
      this.clear = null
      this.resolvedId = null
    }
    const remove = flyMarker(
      snapshot.box,
      destination || snapshot.box,
      snapshot.last && !destination ? 'resolve-final' : 'resolve',
      'rgb(var(--ui-ok))',
      clear,
    )
    const timer = setTimeout(clear, sure(motionDuration(850)))
    this.resolvedId = snapshot.id
    this.clear = clear
    if (destination) {
      // Arka arkaya aynı filtreye varıldığında eski vurguyu devam ettirme.
      if (replay)
        target
          .getAnimations?.()
          .find((a) => a.animationName === effect)
          ?.cancel()
      target.classList.add(effect)
      // Bind completion to this animation, even if the next resolution uses the same button.
      const pulse = target.getAnimations?.().find((animation) => animation.animationName === effect)
      pulse?.finished.then(clear, clear)
    }
  }

  componentWillUnmount() {
    this.clear?.()
  }

  render() {
    return null
  }
}
