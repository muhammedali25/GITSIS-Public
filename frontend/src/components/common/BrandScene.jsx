import { useEffect, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { prefersReducedMotion, subscribeMotion } from '../../utils/motion.js'
import BrandName from './BrandName.jsx'
import Logo from './Logo.jsx'

const clamp = (v) => Math.max(0, Math.min(1, v))
function ease(t, start, end) {
  const x = clamp((t - start) / (end - start))
  return x * x * (3 - 2 * x)
}

function raster(size) {
  const buffer = document.createElement('canvas')
  buffer.width = buffer.height = size
  return buffer.getContext('2d', { willReadFrequently: size === 100 })
}

// Sample the actual mark once. The scan is a tinted copy masked by these same glyphs.
function characterArt(img) {
  const sample = raster(100)
  const atlas = raster(21 * 20)
  const art = raster(1600)
  if (!sample || !atlas || !art) return null
  sample.drawImage(img, 0, 0, 100, 100)
  const rgba = sample.getImageData(0, 0, 100, 100).data
  const glyphs = '·.:+*01IS7GT#OXM8W%@&'
  atlas.font = 'bold 19px monospace'
  atlas.textAlign = 'center'
  atlas.textBaseline = 'middle'
  for (let n = 0; n < 21; n++) {
    atlas.fillStyle = 'rgb(' + (60 + 9 * n) + ',' + (165 + 4 * n) + ',255)'
    atlas.fillText(glyphs[n], 10 + n * 20, 10)
  }
  for (let y = 0; y < 100; y++)
    for (let x = 0; x < 100; x++) {
      const i = (y * 100 + x) * 4
      if (rgba[i + 3] < 60) continue
      const value = (rgba[i] * 0.19 + rgba[i + 1] * 0.57 + rgba[i + 2] * 0.24) / 255
      const tone = Math.min(20, Math.floor(value * 18 + ((x * 37 + y * 61) % 7) * 0.55))
      art.globalAlpha = ((0.12 + 0.88 * clamp(value * 1.65)) * rgba[i + 3]) / 255
      art.drawImage(atlas.canvas, tone * 20, 0, 20, 20, x * 16, y * 16, 16, 16)
    }
  return art.canvas
}

export default function BrandScene() {
  const { lang } = useLang()
  const canvas = useRef(null)
  const [paused, setPaused] = useState(prefersReducedMotion)
  const [available, setAvailable] = useState(false)
  const engine = useRef(null)
  useEffect(() => {
    const node = canvas.current
    if (!window.CanvasRenderingContext2D || !window.matchMedia || !URL.createObjectURL) return
    const surface = node.getContext?.('2d')
    const svg = node.parentElement.querySelector('svg[data-gitsis-logo]')
    if (!surface || !svg) return
    let art,
      request,
      last,
      width,
      height,
      dpr,
      disposed = false,
      visible = true,
      elapsed = 0
    let stopped = prefersReducedMotion()
    const small = window.matchMedia('(max-width: 810px)')
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
    const image = new Image()
    const source = svg.cloneNode(true)
    source.setAttribute('xmlns', svg.namespaceURI)
    source.setAttribute('width', '600')
    source.setAttribute('height', '600')
    const url = URL.createObjectURL(
      new Blob([new XMLSerializer().serializeToString(source)], { type: 'image/svg+xml' }),
    )

    function draw() {
      if (!art || !width || !height) return
      const t = (elapsed % 15400) / 1000
      const zoom = ease(t, 3.25, 5.9) - ease(t, 8.6, 11.2)
      const settle = 0.05 * Math.sin(9 * t) * Math.exp(-3 * t) * (1 - ease(t, 1, 2))
      const size =
        Math.min(width * 0.79, height * 0.72) * (1 + settle + zoom * (small.matches ? 0.64 : 1.32))
      const x = width / 2 - size * (0.5 + zoom * 0.156)
      const y = height / 2 - size * (0.48 + zoom * 0.06)
      surface.setTransform(dpr, 0, 0, dpr, 0, 0)
      surface.clearRect(0, 0, width, height)
      surface.drawImage(art, x, y, size, size)
      const scan = ease(t, 1.1, 3.5) + ease(t, 11.6, 14.5)
      const pos = x + ((scan % 1) * 1.4 - 0.2) * size
      const gradient = surface.createLinearGradient(pos - size * 0.16, 0, pos + size * 0.16, 0)
      gradient.addColorStop(0, 'transparent')
      gradient.addColorStop(0.5, '#b7f8ff')
      gradient.addColorStop(1, 'transparent')
      surface.globalCompositeOperation = 'source-atop'
      surface.fillStyle = gradient
      surface.fillRect(0, 0, width, height)
      surface.globalCompositeOperation = 'source-over'
    }
    function tick(now) {
      if (last == null) last = now
      if (disposed || stopped || document.hidden || !visible) return
      if (now - last >= 1000 / 32) {
        elapsed += Math.min(100, now - last)
        last = now
        draw()
      }
      request = requestAnimationFrame(tick)
    }
    function sync() {
      cancelAnimationFrame(request)
      last = null
      if (!disposed && visible && !document.hidden && art && !stopped)
        request = requestAnimationFrame(tick)
    }
    function resize() {
      width = node.clientWidth
      height = node.clientHeight
      dpr = Math.min(2, window.devicePixelRatio || 1)
      node.width = Math.round(width * dpr)
      node.height = Math.round(height * dpr)
      draw()
    }
    function motionChanged() {
      if (prefersReducedMotion()) {
        stopped = true
        setPaused(true)
        sync()
      }
    }
    engine.current = (pause) => {
      stopped = pause
      sync()
    }
    image.onload = () => {
      if (disposed) return
      try {
        art = characterArt(image)
      } catch {
        return
      }
      if (!art) return
      resize()
      setAvailable(true)
      sync()
    }
    image.src = url
    const observer =
      typeof IntersectionObserver === 'function' &&
      new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting
        sync()
      })
    const sizes = typeof ResizeObserver === 'function' && new ResizeObserver(resize)
    observer?.observe?.(node)
    sizes?.observe?.(node)
    const unsubscribe = subscribeMotion(motionChanged)
    reduce.addEventListener?.('change', motionChanged)
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('resize', resize)
    return () => {
      disposed = true
      engine.current = null
      cancelAnimationFrame(request)
      unsubscribe()
      reduce.removeEventListener?.('change', motionChanged)
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('resize', resize)
      observer?.disconnect?.()
      sizes?.disconnect?.()
      image.onload = null
      URL.revokeObjectURL(url)
    }
  }, [])
  const hint =
    lang === 'en'
      ? paused
        ? 'Play animation'
        : 'Pause animation'
      : paused
        ? 'Animasyonu oynat'
        : 'Animasyonu duraklat'
  return (
    <div className="gx-login-scene">
      <div className="gx-scene-identity">
        <Logo size={34} />
        <BrandName as="h1" nameClassName="font-bold" />
      </div>
      <canvas ref={canvas} aria-hidden="true" />
      {!available && <Logo size={120} className="gx-scene-fallback" />}
      <span className="gx-scene-line">
        {lang === 'en' ? 'Requirements · Traceability' : 'Gereksinim · İzlenebilirlik'}
      </span>
      {available && (
        <button
          type="button"
          className="ui-focus"
          title={hint}
          aria-label={hint}
          onClick={() => {
            engine.current?.(!paused)
            setPaused(!paused)
          }}
        >
          <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" fill="currentColor">
            <path d={paused ? 'M6 3l11 7-11 7z' : 'M5 4h3v12H5zM12 4h3v12h-3z'} />
          </svg>
        </button>
      )}
    </div>
  )
}
