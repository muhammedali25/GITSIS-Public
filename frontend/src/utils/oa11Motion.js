/* OA11-1 · Second selection. Shared WAAPI curves. Use inner visual nodes. */
function oa11Motion(reduced) {
  const running = new WeakMap()
  function run(el, f, t, d = 0, e = 'cubic-bezier(.2,.75,.25,1)') {
    if (!el) return
    running.get(el)?.cancel()
    if (reduced() || !el.animate) return
    const a = el.animate(f, { duration: t, delay: d, fill: d ? 'backwards' : 'none', easing: e })
    running.set(el, a)
    return a
  }
  const tr = (transform) => ({ transform })
  const y = (n) => tr('translateY(' + n + 'px)')
  return {
    printer(last, paper, led) {
      run(
        led,
        [1, 0.15, 1, 0.15, 1, 0.15, 1].map((opacity) => ({ opacity })),
        830,
        0,
        'steps(2)',
      )
      run(
        last,
        [
          { ...y(0), opacity: 1 },
          { ...tr('translate(0,3px) rotate(-3deg)'), offset: 0.2, opacity: 1 },
          { ...tr('translate(28px,-22px) rotate(15deg)'), offset: 0.56, opacity: 0.94 },
          { ...tr('translate(86px,-72px) rotate(36deg)'), opacity: 0 },
        ],
        430,
        0,
        'ease-in',
      )
      return run(
        paper,
        [
          [0, 105],
          [0.26, 105],
          [0.47, 64],
          [0.52, 64],
          [0.68, 30],
          [0.73, 30],
          [0.93, -2],
          [1, 0],
        ].map(([offset, v]) => ({ ...y(v), offset })),
        960,
        0,
        'linear',
      )
    },
    plane(el, scale = 1) {
      return run(
        el,
        [
          [-40, 0, 42, 1],
          [28, -4, 36, 1.08],
          [86, -27, 9, 1],
          [93, -52, -84, 0.96],
          [70, -59, -150, 0.94],
          [49, -40, -196, 0.92],
          [64, -24, -278, 0.95],
          [95, -32, -330, 1.07],
          [165, -92, -362, 0.6],
        ].map(([x, y, d, s], i) => ({
          transform:
            'translate(' +
            x * scale +
            'px,' +
            y * scale +
            'px) rotate(' +
            d +
            'deg) scale(' +
            s +
            ')',
          opacity: i === 8 ? 0 : 1,
        })),
        830,
        0,
        'cubic-bezier(.28,.12,.64,1)',
      )
    },
    roll(el, from, to, fill = false) {
      return run(el, [tr(from), tr(to)], fill ? 330 : 390)
    },
    zoom(chart, from, to, mark, before, after) {
      run(chart, [tr(from), tr(to)], 195)
      return run(mark, [{ top: before }, { top: after }], 195)
    },
    date(panel) {
      return run(
        panel,
        [
          { ...tr('perspective(500px) rotateX(-58deg) scale(.9)'), opacity: 0 },
          { ...tr('perspective(500px) rotateX(3deg) scale(1.01)'), opacity: 1 },
          tr('none'),
        ],
        390,
        55,
      )
    },
    preview(sheet) {
      return run(sheet, [tr('perspective(650px) rotateY(-12deg) translateX(8px)'), tr('none')], 300)
    },
    wave(group, from, to, paths) {
      run(group, [tr(from), tr(to)], 600, 0, 'cubic-bezier(.3,1.3,.52,1)')
      paths.forEach((p, i) =>
        run(p, [tr('translateX(' + (i ? -72 : 72) + 'px)'), tr('translateX(0px)')], 950 + i * 230),
      )
    },
    stop(el) {
      running.get(el)?.cancel()
    },
  }
}

export default oa11Motion
