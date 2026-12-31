/* OA10 · Tutulma. p=0 day, p=1 night. */
function oa10Paint(c, p) {
  const g = c.getContext('2d'),
    cl = (t) => Math.min(1, Math.max(0, t)),
    lin = (x, y, X, Y, cols) => {
      const a = g.createLinearGradient(x, y, X, Y)
      cols.forEach(([n, v]) => a.addColorStop(n, v))
      return a
    },
    box = (x, y, w, h) => {
      g.beginPath()
      g.roundRect(x, y, w, h, h / 2)
    },
    dot = (x, y, r) => {
      g.beginPath()
      g.arc(x, y, r, 0, Math.PI * 2)
    },
    fill = (v) => {
      g.fillStyle = v
      g.fill()
    },
    stroke = (v, w) => {
      g.lineWidth = w
      g.strokeStyle = v
      g.stroke()
    }
  const t = cl(p),
    x = 62 + 108 * p,
    k = cl(1.18 - Math.abs(t - 0.5) * 5),
    day = cl(1 - (t - 0.17) / 0.28),
    moon = cl((t - 0.55) / 0.29),
    white = '#fff',
    black = '#28272a'
  g.setTransform(c.width / 232, 0, 0, c.height / 104, 0, 0)
  g.clearRect(0, 0, 232, 104)
  g.lineCap = 'round'
  function sun(X, r, color, open) {
    dot(X, 52, r)
    if (open) stroke(color, 3.2)
    else fill(color)
    g.save()
    g.translate(X, 52)
    g.rotate((1 - day) * 0.48)
    for (let i = 0; i < 8; i++) {
      g.rotate(Math.PI / 4)
      g.beginPath()
      g.moveTo(0, r + 5)
      g.lineTo(0, r + 11)
      stroke(color, 3.4)
    }
    g.restore()
  }
  function crescent(X, r, d, open) {
    const a = Math.acos(d / (2 * r))
    g.save()
    g.translate(X, 52)
    g.rotate(-0.78)
    g.beginPath()
    g.arc(0, 0, r, a, Math.PI * 2 - a)
    g.arc(d, 0, r, Math.PI + a, Math.PI - a, true)
    g.closePath()
    if (open) stroke(black, 3.2)
    else fill(white)
    g.restore()
  }
  g.save()
  box(1.6, 1.6, 228.8, 100.8)
  g.clip()
  fill('rgba(255,255,255,' + (0.06 + 0.1 * (1 - t)) + ')')
  g.globalAlpha = 0.045 + 0.1 * t + 0.11 * k
  fill('#08090c')
  g.globalAlpha = 1
  g.globalAlpha = 0.75 * day
  crescent(170, 16, 14, true)
  g.globalAlpha = 0.78 * moon
  sun(62, 8, white, true)
  g.globalAlpha = 1
  const w = 108 + 7 * k,
    L = x - w / 2
  g.save()
  box(L, 8, w, 88)
  g.shadowColor = '#0a06068c'
  g.shadowBlur = c.width / 28
  g.shadowOffsetY = c.height / 32
  fill('rgba(255,255,255,' + 0.59 * (1 - t) + ')')
  g.restore()
  g.save()
  box(L, 8, w, 88)
  g.clip()
  const lens = g.createRadialGradient(x - 8, 46, 7, x, 52, 58)
  lens.addColorStop(0, '#ffffff08')
  lens.addColorStop(0.53, '#ffffff09')
  lens.addColorStop(0.76, '#0b070930')
  lens.addColorStop(1, '#ffffff6b')
  fill(lens)
  g.globalAlpha = cl(0.45 * t + k)
  fill('#0c090dbb')
  g.globalAlpha = 1
  const rim = lin(L, 12, L + w, 92, [
    [0, '#fffffffd'],
    [0.22, '#ffffff98'],
    [0.46, '#100f1136'],
    [0.67, '#0e090f6e'],
    [0.89, '#ffffffda'],
    [1, '#fff6de8e'],
  ])
  stroke(rim, 5)
  box(L + 4, 12, w - 8, 80)
  stroke('#ffffff34', 1.9)
  const gleam = lin(x - 74 + 42 * t, 0, x + 16 + 42 * t, 20, [
    [0, '#fff0'],
    [0.5, '#ffffff25'],
    [1, '#fff0'],
  ])
  g.fillStyle = gleam
  g.fillRect(L, 8, w, 88)
  g.globalAlpha = day
  sun(x, 13, black, false)
  g.globalAlpha = cl((1 - Math.max(day, moon)) ** 1.5)
  const halo = g.createRadialGradient(x, 52, 14, x, 52, 36)
  halo.addColorStop(0, '#fffad8')
  halo.addColorStop(0.15, '#fbd69696')
  halo.addColorStop(1, '#fcc07400')
  dot(x, 52, 36)
  fill(halo)
  dot(x, 52, 15.5)
  fill('#110e11')
  stroke('#ffe9ba', 2.3)
  g.globalAlpha = cl(moon * 2.4)
  if (moon > 0) crescent(x, 22, 19 * moon, false)
  g.restore()
  g.restore()
  box(1.6, 1.6, 228.8, 100.8)
  stroke(
    lin(0, 0, 218, 98, [
      [0, '#ffffff9c'],
      [0.27, '#aaa19a9a'],
      [0.62, '#42383270'],
      [1, '#ffffff82'],
    ]),
    2.6,
  )
}
function oa10Lens(c, dark, reduced) {
  c.width = 464
  c.height = 208
  let p = +dark,
    raf = 0
  function paint(v) {
    p = v
    oa10Paint(c, p)
  }
  function jump(v) {
    cancelAnimationFrame(raf)
    paint(+v)
  }
  function to(v) {
    cancelAnimationFrame(raf)
    const first = p,
      goal = +v,
      begin = performance.now()
    if (reduced() || Math.abs(first - goal) < 0.001) return paint(goal)
    const points = [
      [0, 0],
      [0.14, 0.105],
      [0.34, 0.435],
      [0.43, 0.5],
      [0.55, 0.535],
      [0.78, 0.966],
      [0.88, 1.017],
      [1, 1],
    ]
    const duration = 1800 * Math.max(0.35, Math.min(1, Math.abs(first - goal)))
    function step(now) {
      const z = Math.max(0, (now - begin) / duration)
      if (z >= 1 || reduced()) return paint(goal)
      const j = points.findIndex((a) => a[0] > z),
        a = points[j - 1],
        b = points[j],
        u = (z - a[0]) / (b[0] - a[0]),
        u2 = u * u,
        u3 = u2 * u
      const slope = (i) =>
        i === 0 || i === points.length - 1
          ? 0
          : (points[i + 1][1] - points[i - 1][1]) / (points[i + 1][0] - points[i - 1][0])
      const f =
        a[1] +
        (b[1] - a[1]) * (3 * u2 - 2 * u3) +
        (b[0] - a[0]) * ((u3 - 2 * u2 + u) * slope(j - 1) + (u3 - u2) * slope(j))
      paint(first + (goal - first) * f)
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
  }
  paint(p)
  return {
    jump,
    to,
    destroy() {
      cancelAnimationFrame(raf)
    },
  }
}

export default oa10Lens
