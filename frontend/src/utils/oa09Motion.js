/* OA09 · Shared button motion primitives */
function oa09Motion(reduced) {
  const E = 'cubic-bezier(.2,.72,.2,1)',
    jobs = new WeakMap()
  const scale = (...xs) => xs.map((x) => ({ transform: 'scale(' + x + ')' }))
  const tx = (x) => ({ transform: 'translateX(' + x + 'px)' })
  function play(el, frames, duration, delay = 0, easing = E, extra = {}) {
    if (!el) return
    jobs.get(el)?.cancel()
    if (reduced() || typeof el.animate !== 'function') return
    const a = el.animate(frames, {
      duration,
      delay,
      easing,
      fill: delay ? 'backwards' : 'none',
      ...extra,
    })
    jobs.set(el, a)
    return a
  }
  function travel(el, from, to, d, e = E) {
    if (!el) return
    el.style.transform = to
    return play(el, [{ transform: from }, { transform: to }], d, 0, e)
  }
  return {
    save(spinner, bar) {
      play(
        spinner,
        [{ transform: 'rotate(0deg)' }, { transform: 'rotate(720deg)' }],
        1150,
        0,
        'linear',
        { iterations: Infinity },
      )
      return play(
        bar,
        [
          { transform: 'scaleX(0)' },
          { transform: 'scaleX(.72)', offset: 0.54 },
          { transform: 'scaleX(.94)' },
        ],
        1150,
        0,
        E,
        { fill: 'forwards' },
      )
    },
    result(icon, fail, button) {
      play(icon, scale(0.4, 1.26, 1), 360)
      if (fail) play(button, [0, -4, 3, -2, 0].map(tx), 300)
    },
    press(el) {
      return play(el, scale(1, 0.94), 100)
    },
    done(el, path, ring) {
      play(el, scale(0.94, 1.05, 1), 310)
      play(
        path,
        [
          { strokeDasharray: '1', strokeDashoffset: 1 },
          { strokeDasharray: '1', strokeDashoffset: 0 },
        ],
        330,
      )
      return play(
        ring,
        [
          { opacity: 0.95, inset: '0px' },
          { opacity: 0, inset: '-10px' },
        ],
        490,
      )
    },
    segment(el, from, to) {
      return travel(el, from, to, 320, 'cubic-bezier(.23,1.32,.47,1)')
    },
    copy(icon, label) {
      play(
        icon,
        [
          { transform: 'rotate(-65deg) scale(.4)' },
          { transform: 'rotate(6deg) scale(1.2)' },
          { transform: 'none' },
        ],
        360,
      )
      play(label, [{ transform: 'translateY(6px)' }, { transform: 'translateY(0)' }], 240)
    },
    outline(el) {
      return play(el, [{ strokeDashoffset: 100 }, { strokeDashoffset: 0 }], 455)
    },
    arrow(el) {
      return play(el, [tx(0), tx(24)], 330)
    },
    fly(el, x, y, dx, dy, lift, sign = 1) {
      return play(
        el,
        Array.from({ length: 29 }, (_, i) => {
          const t = i / 28,
            r = 4 * t * (1 - t)
          return {
            transform:
              'translate(' +
              (x + dx * t) +
              'px,' +
              (y + dy * t - lift * r) +
              'px) rotate(' +
              sign * 144 * t +
              'deg) scale(' +
              (0.94 + 0.38 * r) +
              ')',
          }
        }),
        580,
        0,
        'cubic-bezier(.30,.08,.38,1)',
      )
    },
    pulse(el) {
      return play(el, scale(1, 1.14, 0.97, 1), 350)
    },
    bell(el, badge, rings) {
      play(
        el,
        [0, -23, 18, -12, 7, -3, 0].map((x) => ({
          transform: 'rotate(' + x + 'deg)',
          easing: 'ease-in-out',
        })),
        610,
        0,
        'linear',
      )
      play(badge, scale(0.65, 1.32, 0.92, 1), 390)
      rings.forEach((ring, i) =>
        play(
          ring,
          [
            { transform: 'scale(.94)', opacity: 0 },
            { transform: 'scale(1.12)', opacity: 0.72, offset: 0.18 },
            { transform: 'scale(1.84)', opacity: 0 },
          ],
          720,
          i * 125,
          'cubic-bezier(.16,.48,.28,1)',
        ),
      )
    },
    hold(el) {
      return play(el, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], 900, 0, 'linear', {
        fill: 'forwards',
      })
    },
    cancel(el, from) {
      return play(el, [{ transform: from }, { transform: 'scaleX(0)' }], 140)
    },
    stop(el) {
      jobs.get(el)?.cancel()
    },
  }
}

export default oa09Motion
