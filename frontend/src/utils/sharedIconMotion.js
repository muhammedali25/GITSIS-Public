// OA-06. Poses are already in final milliseconds. Do not apply motionTempo here.
const oa6Recipes = {
  gear: [743, '0 0 0 1', '0 0 38 1.14', '0 0 66 1.05', '0 0 57 1', '0 0 60 1'],
  book: [765, '', '0 -1 -5 1.10', '0 -1 4 1.08', '0 0 -2 1.02', ''],
  add: [560, '', '0 0 34 1.18', '0 0 96 1.07', '0 0 88 1', '0 0 90 1'],
  present: [660, '', '0 1 0 1.06 .77', '0 -1.4 0 1.1 1.13', '0 .4 0 .98 .96', ''],
  full: [640, '', '0 0 0 .82', '0 0 0 1.16', '0 0 0 .96', ''],
  restore: [640, '', '0 0 0 1.13', '0 0 0 .79', '0 0 0 1.05', ''],
  search: [920, '', '-1.5 .5 -10 1.12', '1.35 -1 8 1.12', '-.6 .3 -4 1.04', ''],
  help: [680, '', '0 -.6 -14 1.1', '0 -1.35 10 1.11', '0 0 -4 1.02', ''],
  palette: [916, '', '-1 -.6 -14 1.1', '1 -.5 10 1.11', '0 0 -4 1.02', ''],
  mode: [480, '', '0 1.8 0 1.14', '0 -.9 0 1.05', '0 .5 0 1', ''],
  account: [700, '', '0 .65 -5 .96', '0 -1.5 5 1.13', '0 .2 -2 1.02', ''],
  bell: [760, '', '0 0 -22 1.1', '0 0 17 1.08', '0 0 -10 1.03', '0 0 5 1', ''],
  sync: [760, '', '0 0 65 1.10', '0 0 150 1.1', '0 0 186 1', '0 0 180 1'],
  rail: [620, '', '-1.8 0 0 .84 1.05', '1.65 0 0 1.1 1', '-.55 0 0 .97 1', ''],
  close: [520, '', '0 0 30 .86', '0 0 96 1.15', '0 0 88 1', '0 0 90 1'],
  more: [620, '', '-1.5 0 0 1.12', '1.5 0 0 1.12', '-.5 0 0 1.02', ''],
  keys: [660, '', '0 .9 0 1.03 .85', '0 -1.2 0 1.11 1.13', '0 .3 0 .99 .95', ''],
  globe: [740, '', '0 0 -15 1.09', '0 0 12 1.11', '0 0 -4 1', ''],
  sun: [720, '', '0 0 20 1.12', '0 0 49 1.09', '0 0 43 1.02', '0 0 45 1'],
  moon: [720, '', '0 0 -16 1.12', '0 0 13 1.10', '0 0 -5 1', ''],
  check: [550, '', '0 .6 -6 .85', '0 -1 5 1.18', '0 0 -2 1.02', ''],
  star: [610, '', '0 .2 -15 .9', '0 -.8 12 1.18', '0 0 -3 1.03', ''],
  edit: [670, '', '-1.6 1 -7 1.08', '1.5 -.8 6 1.09', '-.6 .4 -3 1', ''],
  history: [750, '', '0 0 -58 1.09', '0 0 10 1.06', '0 0 -4 1', ''],
  exit: [580, '', '-1.3 0 0 1', '2 0 0 1.08', '-.5 0 0 1', ''],
  save: [610, '', '0 -1.4 0 1.09', '0 1 0 1.08 .86', '0 -.6 0 1 1.05', ''],
  folder: [640, '', '-.4 -.7 -8 1.05', '0 -1.2 5 1.1', '0 0 -2 1', ''],
  up: [480, '', '0 -1.8 0 1.14', '0 .9 0 1.05', '0 -.5 0 1', ''],
  forward: [500, '', '1.9 0 0 1.12', '-1 0 0 1.04', '.4 0 0 1', ''],
  back: [500, '', '-1.9 0 0 1.12', '1 0 0 1.04', '-.4 0 0 1', ''],
}
const oa6Active = new WeakMap()
export function oa6Stop(svg) {
  const list = oa6Active.get(svg)
  if (list) {
    list.forEach((a) => a.cancel())
    oa6Active.delete(svg)
  }
}
// `ms`: sol menü ve iğne ortak süreyle oynar; verilmezse tarifin kendi süresi.
export function oa6Play(svg, key, ms) {
  const recipe = oa6Recipes[key]
  if (!svg || !recipe || !svg.animate || !svg.isConnected) return
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return oa6Stop(svg)
  if (oa6Active.get(svg)?.some((a) => a.playState === 'running' || a.pending)) return
  const [own, ...poses] = recipe
  const duration = ms || own
  const parts = []
  function run(el, frames, ms = duration, delay = 0) {
    const a = el.animate(
      frames.map((transform, i) => ({
        transform,
        easing: i === 0 ? 'cubic-bezier(.28,0,.44,1)' : 'cubic-bezier(.4,0,.35,1)',
      })),
      { duration: ms, delay, iterations: 1, fill: 'none', composite: 'add' },
    )
    parts.push(a)
  }
  run(
    svg,
    poses.map((p) => {
      const [x = 0, y = 0, deg = 0, sx = 1, sy = sx] = p ? p.split(' ').map(Number) : []
      return (
        'translate(' + x + 'px,' + y + 'px) rotate(' + deg + 'deg) scale(' + sx + ',' + sy + ')'
      )
    }),
  )
  const child = (name) => svg.querySelector('[data-oa6-part="' + name + '"]')
  const page = child('page'),
    head = child('head'),
    dot = child('dot')
  const question = child('question')
  if (key === 'help' && question)
    run(
      question,
      ['rotate(0deg)', 'rotate(-13deg)', 'rotate(5deg)', 'rotate(0deg)'],
      duration * 0.8,
    )
  if (key === 'book' && page)
    run(page, ['scaleX(1)', 'scaleX(.28)', 'scaleX(1.06)', 'scaleX(1)'], duration * 0.89)
  if (key === 'account' && head)
    run(
      head,
      ['translateY(0)', 'translateY(1.7px)', 'translateY(-.5px)', 'translateY(0)'],
      duration * 0.87,
    )
  if (key === 'help' && dot)
    run(dot, ['scale(1)', 'scale(1.65)', 'scale(.95)', 'scale(1)'], duration * 0.65, 100)
  if (key === 'palette' || key === 'more' || key === 'keys')
    svg.querySelectorAll('[data-oa6-part="pulse"]').forEach((part, i) => {
      if (i < 4)
        run(part, ['scale(1)', 'scale(1.55)', 'scale(1)'], duration * 0.6, i * duration * 0.1)
    })
  for (const [name, x, y] of [
    ['ne', 1.6, -1.6],
    ['sw', -1.6, 1.6],
    ['left', -2, 0],
    ['right', 2, 0],
  ]) {
    if (!['full', 'restore', 'rail'].includes(key)) continue
    const node = child(name)
    if (!node) continue
    const sign = key === 'restore' ? -1 : 1
    run(node, [
      'translate(0px,0px)',
      'translate(' + x * sign + 'px,' + y * sign + 'px)',
      'translate(' + -x * sign * 0.25 + 'px,' + -y * sign * 0.25 + 'px)',
      'translate(0px,0px)',
    ])
  }
  oa6Active.set(svg, parts)
  return Promise.allSettled(parts.map((a) => a.finished)).then(() => {
    if (oa6Active.get(svg) === parts) oa6Active.delete(svg)
  })
}
