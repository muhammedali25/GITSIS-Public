import { usePreview } from './ActionScenes.jsx'
import { Segments } from './ButtonMotions.jsx'
import { motionDuration } from '../../utils/motionTempo.js'
import { retryGlass } from '../../utils/refraction.js'
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { PreviewAction } from './PreferencesFrame.jsx'
import SettingsRail from './SettingsRail.jsx'
import { IconDevices } from './glyphs.jsx'
import Logo from './Logo.jsx'
import { createPortal } from 'react-dom'
import { IconClose, IconEye, IconLayers, IconMoon, IconReset, IconSun } from './Icons.jsx'
import { useThemeToggle } from './ThemeLangToggle.jsx'
import {
  DEFAULT_MODERN_GLASS,
  normalizeGlass,
  OPAQUE_GLASS_QUERY,
  PATTERNS,
  patternOf,
  supportsRefraction,
} from '../../utils/modernGlass.js'
import {
  motionLimited,
  prefersReducedMotion,
  subscribeMotion,
  toggleMotionLimit,
} from '../../utils/motion.js'
import useMediaQuery from '../ui/useMediaQuery.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { themeOf, useUiPref } from '../../utils/uiPrefs.js'

const sliders = [
  [
    'refraction',
    'Köşe kırılması',
    'Corner refraction',
    'Köşelerdeki deseni büker.',
    'Bends the pattern at the corners.',
  ],
  ['blur', 'Bulanıklık', 'Blur', 'Arka planı yumuşatır.', 'Softens the background.'],
  [
    'sharpness',
    'Kenar keskinliği',
    'Edge sharpness',
    'Camın kenarını belirginleştirir.',
    'Defines the rim of the glass.',
  ],
  [
    'transparency',
    'Cam saydamlığı',
    'Glass transparency',
    'Arka planı daha çok gösterir.',
    'Reveals more of the background.',
  ],
]

function ThemeCard({ active, modern = false, text, onSelect, samplePattern, dark }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onSelect}
      className="gp-family"
      data-modern={modern}
    >
      <span
        className="gp-scene"
        aria-hidden="true"
        data-wall-sample={samplePattern}
        style={
          samplePattern
            ? { '--wall-art': dark ? 'var(--wall-night)' : 'var(--wall-day)' }
            : undefined
        }
      >
        <span className="gp-sidebar">
          <i />
          <i />
          <i />
        </span>
        <span className="gp-chart">
          <span />
          {[35, 62, 45, 85, 74, 54].map((h) => (
            <i key={h} style={{ height: h + '%' }} />
          ))}
        </span>
      </span>
      <span className="gp-caption">
        <span className="gp-dot" aria-hidden="true" />
        {text}
      </span>
    </button>
  )
}

export function ReducedMotionControl() {
  const { lang } = useLang()
  const system = useMediaQuery('(prefers-reduced-motion: reduce)')
  const limited = useSyncExternalStore(subscribeMotion, motionLimited, () => true)
  return (
    <label className="gx-reduce-setting">
      <span>
        {lang === 'en' ? 'Reduce motion' : 'Hareketi azalt'}
        {system && (
          <small>{lang === 'en' ? ' · Enabled by system' : ' · Sistem ayarı etkin'}</small>
        )}
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-checked={system || limited}
        disabled={system}
        checked={system || limited}
        onChange={toggleMotionLimit}
      />
    </label>
  )
}

function Movement({ en }) {
  const limited = useSyncExternalStore(subscribeMotion, motionLimited, () => true)
  const system = useMediaQuery('(prefers-reduced-motion: reduce)')
  const [preview, setPreview] = useState(0)
  const [speed, setSpeed] = useUiPref('motionSpeed')
  const speedId = useId()
  const speedText = speed === 100 ? (en ? 'Normal' : 'Olağan') : en ? speed + '%' : '%' + speed
  return (
    <section
      className="gp-section gp-motion"
      data-settings-glass=""
      data-setting-target="motion"
      tabIndex={-1}
    >
      <strong>{en ? 'Animations' : 'Animasyonlar'}</strong>
      <div className="gp-line gp-motion-line">
        <div>
          <b>{en ? 'Opening and completion animations' : 'Açılış ve tamamlama animasyonları'}</b>
          <p>
            {system
              ? en
                ? 'Reduced motion is enabled on your device.'
                : 'Cihazınızda hareket azaltma açık.'
              : en
                ? 'Animate panels, buttons and icons. Your device’s reduced motion preference takes priority.'
                : 'Panellerin, düğmelerin ve simgelerin hareketlerini açar. Sistemde hareket azaltılmışsa animasyonlar kapanır.'}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-label={en ? 'Animations' : 'Animasyonlar'}
          aria-checked={!system && !limited}
          disabled={system}
          className="gp-switch"
          onClick={toggleMotionLimit}
        >
          <span />
        </button>
      </div>
      <div className="gp-range">
        <label htmlFor={speedId}>{en ? 'Animation speed' : 'Animasyon hızı'}</label>
        <output aria-hidden="true" htmlFor={speedId}>
          {speedText}
        </output>
        <input
          id={speedId}
          style={{ '--glass-level': (speed - 50) / 1.5 + '%' }}
          type="range"
          min="50"
          max="200"
          step="25"
          value={speed}
          aria-valuetext={speedText}
          disabled={system || limited}
          onChange={(e) => setSpeed(e.currentTarget.valueAsNumber)}
        />
      </div>
      <div className="gp-samples">
        <div className="gp-sample">
          <span
            className="gp-brand"
            key={'logo' + preview}
            data-playing={preview > 0 && !system && !limited}
          >
            <Logo size={40} />
          </span>
          <button
            type="button"
            className="gp-quiet"
            disabled={system || limited}
            onClick={() => setPreview((x) => Math.abs(x) + 1)}
          >
            {en ? 'Preview opening' : 'Açılışı önizle'}
          </button>
        </div>
        <div className="gp-sample gp-sample-chart">
          <div className="gp-line">
            <b>{en ? 'Chart motion' : 'Grafik hareketi'}</b>
            <button
              type="button"
              className="gp-quiet"
              disabled={system || limited}
              onClick={() => setPreview((x) => -Math.abs(x) - 1)}
            >
              {en ? 'Play chart' : 'Grafiği oynat'}
            </button>
          </div>
          <div className="gp-demo-charts">
            {[false, true].map((reduced) => (
              <div key={String(reduced)}>
                <span
                  className="gp-bars"
                  aria-hidden="true"
                  key={preview}
                  data-playing={preview < 0 && !system && !limited && !reduced}
                >
                  {[50, 95, 72].map((n, i) => (
                    <i
                      key={n}
                      style={{ height: n + '%', animationDelay: i * motionDuration(50) + 'ms' }}
                    />
                  ))}
                </span>
                <span>{reduced ? (en ? 'Reduced' : 'Azaltılmış') : 'Normal'}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

function GlassSymbol({ name }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {name === 'refraction' ? (
        <>
          <circle cx="9" cy="9" r="6.5" />
          <circle cx="15" cy="15" r="6.5" />
        </>
      ) : name === 'blur' ? (
        <path d="M8 3C6 6 3 9 3 12a5 5 0 0 0 10 0c0-3-3-6-5-9Zm7 3c2 3 6 7 6 10a5 5 0 0 1-8 4" />
      ) : name === 'sharpness' ? (
        <path d="M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5m4-3h10" />
      ) : (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 3a9 9 0 0 1 0 18Z" fill="currentColor" />
        </>
      )}
    </svg>
  )
}

function GlassControls({ en, patternName, live, preview, theme }) {
  const sample = usePreview(preview)
  const id = useId()
  const [saved, setGlass] = useUiPref('modernGlass')
  const glass = normalizeGlass(saved)
  const opaque = useMediaQuery(OPAQUE_GLASS_QUERY)
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  const [limited, setLimited] = useState(false)
  const [cooling, setCooling] = useState(false)
  useEffect(() => {
    const sync = () => {
      setLimited(prefersReducedMotion())
      setCooling(document.documentElement.dataset.glass === 'soft')
    }
    const observer = new MutationObserver(sync)
    observer.observe(document.documentElement, { attributeFilter: ['data-glass'] })
    const off = subscribeMotion(sync)
    sync()
    return () => {
      observer.disconnect()
      off()
    }
  }, [reduced])
  const solid =
    opaque ||
    !(
      globalThis.CSS?.supports?.('backdrop-filter', 'blur(1px)') ||
      globalThis.CSS?.supports?.('-webkit-backdrop-filter', 'blur(1px)')
    )
  const canRetry = cooling && !solid && !limited && supportsRefraction()
  const noLens = solid || limited || cooling || !supportsRefraction()
  return (
    <section
      className="gp-section"
      data-settings-glass={live ? undefined : ''}
      data-setting-target="glass"
      tabIndex={-1}
    >
      <div className="gp-line">
        <strong>{live ? patternName : en ? 'Glass effect' : 'Cam efekti'}</strong>
        {!live && <span className="gp-current-pattern">{patternName}</span>}
        <button
          type="button"
          className="gp-quiet"
          disabled={sliders.every(([key]) => glass[key] === DEFAULT_MODERN_GLASS[key])}
          onClick={() => setGlass(DEFAULT_MODERN_GLASS)}
          title={en ? 'Reset all four settings' : 'Dört cam ayarını başlangıç değerlerine döndür'}
        >
          <IconReset size={14} />
          {en ? 'Reset glass' : 'Varsayılana dön'}
        </button>
      </div>
      <div className="gp-optics">
        <div className="gp-ranges">
          {sliders.map(([key, tr, name, tip, help]) => {
            const uid = id + '-' + key
            const value = en ? glass[key] + '%' : '%' + glass[key]
            const disabled = key === 'refraction' ? noLens : solid
            return (
              <div className="gp-range" key={key}>
                <label htmlFor={uid}>
                  <GlassSymbol name={key} />
                  {en ? name : tr}
                </label>
                <output aria-hidden="true" htmlFor={uid}>
                  {value}
                </output>
                <input
                  id={uid}
                  style={{ '--glass-level': glass[key] + '%' }}
                  type="range"
                  min="0"
                  max="100"
                  step="1"
                  value={glass[key]}
                  aria-valuetext={value}
                  aria-describedby={uid + '-tip' + (disabled ? ' ' + id + '-fallback' : '')}
                  disabled={disabled}
                  onChange={(e) => setGlass({ ...glass, [key]: e.currentTarget.valueAsNumber })}
                />
                <span id={uid + '-tip'}>{en ? help : tip}</span>
              </div>
            )
          })}
        </div>
        <div className="gx-wall-stage" aria-hidden="true" title={patternName} hidden={live}>
          <span
            ref={sample}
            className="oa11-wall-inset"
            data-wall-sample={preview || undefined}
            style={
              preview
                ? {
                    backgroundImage: theme === 'dark' ? 'var(--wall-night)' : 'var(--wall-day)',
                  }
                : undefined
            }
          />
          <div data-glass-preview="">
            <strong>
              <Logo size={20} /> GİTSİS
            </strong>
          </div>
        </div>
      </div>
      {noLens && (
        <p role="status" id={id + '-fallback'}>
          {canRetry ? (
            <>
              {en
                ? 'Refraction is paused to keep scrolling smooth. It will resume automatically.'
                : 'Akıcı kaydırma için köşe kırılmasına ara verildi. Otomatik olarak yeniden açılacak.'}{' '}
              <button type="button" className="gp-quiet ui-focus" onClick={retryGlass}>
                {en ? 'Resume now' : 'Şimdi yeniden aç'}
              </button>
            </>
          ) : solid ? (
            en ? (
              'Solid surfaces are active on this device.'
            ) : (
              'Bu cihazda opak yüzeyler kullanılıyor.'
            )
          ) : en ? (
            'Refraction is unavailable with the current browser or motion settings.'
          ) : (
            'Tarayıcı veya hareket ayarı nedeniyle köşe kırılması kapalı.'
          )}
        </p>
      )}
    </section>
  )
}

export default function PaletteControl({ onClose }) {
  const { lang } = useLang()
  const en = lang === 'en'
  const [palette, setPalette] = useUiPref('palette')
  const family = themeOf(palette)
  const modern = family === 'modern'
  const { theme, themeMode, setThemeMode } = useThemeToggle()
  const [saved, setPattern] = useUiPref('modernPattern')
  const pattern = patternOf(saved)
  const [hovered, hover] = useState(null)
  const [focused, focus] = useState(null)
  const preview = modern ? hovered || focused : null
  useEffect(() => {
    const reset = () => {
      hover(null)
      focus(null)
    }
    window.addEventListener('blur', reset)
    return () => window.removeEventListener('blur', reset)
  }, [])
  const patternName =
    PATTERNS.find(([key]) => key === (preview || pattern))[en ? 2 : 1] +
    ' · ' +
    (theme === 'dark' ? (en ? 'Dark' : 'Koyu') : en ? 'Light' : 'Açık')
  const id = useId(),
    dialog = useRef(null),
    body = useRef(null),
    view = useRef(null),
    scrollPosition = useRef(0)
  const [live, setLive] = useState(false),
    [left, setLeft] = useState(false)
  const popup = !!onClose || live
  const done = () => {
    setLive(false)
    setLeft(false)
    onClose?.()
  }
  useLayoutEffect(() => {
    if (!popup) return
    const el = dialog.current
    if (!el.open) el.showModal()
    return () => el.close()
  }, [popup])
  useLayoutEffect(() => {
    if (live && modern)
      body.current?.querySelector('input[type=range]:enabled')?.focus({ preventScroll: true })
    if (!modern && live) setLive(false)
    if (!live && scrollPosition.current !== null && body.current)
      body.current.scrollTop = scrollPosition.current
  }, [live, modern])
  const toggle = () => {
    if (!live) scrollPosition.current = body.current?.scrollTop || 0
    else requestAnimationFrame(() => view.current?.focus({ preventScroll: true }))
    setLive(!live)
  }
  const viewLabel = live
    ? en
      ? 'All settings'
      : 'Tüm ayarlar'
    : en
      ? 'View in app'
      : 'Uygulamada gör'
  const switchView = modern && (
    <button
      type="button"
      className="gp-view"
      aria-label={viewLabel}
      data-tip={viewLabel}
      ref={view}
      onClick={toggle}
    >
      {live ? <IconLayers size={16} /> : <IconEye size={16} />}
      <span>{viewLabel}</span>
    </button>
  )
  const [section, setSection] = useState('theme')
  const targets = [
    ['theme', en ? 'Theme' : 'Tema', 'classic modern koyu açık sistem dark light klasik'],
    ...(modern
      ? [
          ['pattern', en ? 'Modern background' : 'Modern arka plan', PATTERNS.flat().join(' ')],
          ['glass', en ? 'Glass effect' : 'Cam efekti', sliders.flat().join(' ')],
        ]
      : []),
    [
      'motion',
      en ? 'Animations' : 'Animasyonlar',
      'hareket grafik motion önizleme hız animasyon yavaş hızlı speed',
    ],
  ]
  const pick = (key) => {
    const el = body.current?.querySelector('[data-setting-target="' + key + '"]')
    setSection(key)
    el?.focus({ preventScroll: true })
    el?.scrollIntoView?.({ block: 'start', inline: 'nearest' })
  }
  const contents = (
    <div className="gp-settings" data-live={live}>
      <section
        className="gp-section"
        data-settings-glass=""
        data-setting-target="theme"
        tabIndex={-1}
        hidden={live}
      >
        <div className="gp-line">
          <strong>{en ? 'Theme' : 'Tema'}</strong>
          <Segments
            value={themeMode}
            role="group"
            aria-label={en ? 'Color mode' : 'Renk modu'}
            data-testid="account-theme-mode"
            className="gp-modes"
          >
            {['light', 'dark', 'system'].map((key, i) => (
              <button
                type="button"
                key={key}
                aria-pressed={themeMode === key}
                onClick={() => setThemeMode(key)}
              >
                {i === 0 ? (
                  <IconSun size={14} />
                ) : i === 1 ? (
                  <IconMoon size={14} />
                ) : (
                  <IconDevices size={14} />
                )}
                {(en ? ['Light', 'Dark', 'System'] : ['Açık', 'Koyu', 'Sistem'])[i]}
              </button>
            ))}
          </Segments>
        </div>
        <div
          className="gp-families"
          role="group"
          aria-label={en ? 'Color palette' : 'Renk paleti'}
          data-testid="account-palette"
        >
          <ThemeCard
            text={en ? 'Classic' : 'Klasik'}
            active={family === 'classic'}
            modern={false}
            onSelect={() => setPalette('classic')}
          />
          <ThemeCard
            text="Modern"
            active={modern}
            modern
            samplePattern={modern ? preview || pattern : undefined}
            dark={theme === 'dark'}
            onSelect={() => setPalette('modern')}
          />
        </div>
      </section>
      {modern && (
        <>
          <section
            className="gp-section"
            data-settings-glass=""
            data-setting-target="pattern"
            tabIndex={-1}
            hidden={live}
          >
            <div className="gp-line">
              <div>
                <strong>{en ? 'Modern background' : 'Modern arka plan'}</strong>
                <p>
                  {en
                    ? 'Light on the left, dark on the right. The pattern follows the selected mode.'
                    : 'Solda açık, sağda koyu görünüm. Seçtiğiniz desen tema moduna uyum sağlar.'}
                </p>
              </div>
            </div>
            <div
              className="gx-patterns"
              role="radiogroup"
              aria-label={en ? 'Background pattern' : 'Arka plan deseni'}
            >
              {PATTERNS.map(([key, tr, english]) => (
                <label
                  key={key}
                  className="gx-pattern"
                  data-wall-sample={key}
                  onPointerEnter={(e) => {
                    if (e.pointerType !== 'touch' && !e.buttons) hover(key)
                  }}
                  onPointerLeave={() => hover(null)}
                  onPointerCancel={() => hover(null)}
                  onFocus={(e) => {
                    if (e.target.matches(':focus-visible')) focus(key)
                  }}
                  onBlur={() => focus(null)}
                >
                  <input
                    type="radio"
                    className="sr-only"
                    name={id}
                    value={key}
                    checked={pattern === key}
                    onChange={() => setPattern(key)}
                  />
                  <span className="gx-wall-pair" aria-hidden="true">
                    <span />
                    <span />
                  </span>
                  <span className="gx-pattern-caption">
                    <span className="gp-dot" aria-hidden="true" />
                    {en ? english : tr}
                  </span>
                </label>
              ))}
            </div>
          </section>
          <GlassControls
            en={en}
            patternName={patternName}
            live={live}
            preview={preview}
            theme={theme}
          />
        </>
      )}
      <div hidden={live}>
        <Movement en={en} />
      </div>
      {!popup && modern && <PreviewAction>{switchView}</PreviewAction>}
    </div>
  )
  const settings = (
    <div className="gp-body" ref={body}>
      {popup && !live ? (
        <SettingsRail
          items={targets}
          active={targets.some(([key]) => key === section) ? section : 'theme'}
          onSelect={pick}
        >
          {contents}
        </SettingsRail>
      ) : (
        contents
      )}
    </div>
  )
  if (!popup) return settings
  return createPortal(
    <dialog
      ref={dialog}
      className="gp-dialog"
      aria-labelledby={id + '-title'}
      data-live={live}
      data-left={left}
      onCancel={(e) => {
        e.preventDefault()
        done()
      }}
      onClick={(e) => {
        if (e.target === dialog.current) done()
      }}
    >
      <header className="gp-line">
        <h2 id={id + '-title'}>
          <IconLayers size={20} />
          {live
            ? en
              ? 'Glass effect'
              : 'Cam efekti'
            : en
              ? 'Theme and appearance'
              : 'Tema ve görünüm'}
        </h2>
        {live && (
          <button type="button" className="gp-quiet gp-dock" onClick={() => setLeft(!left)}>
            {left ? (en ? 'Move right' : 'Sağa taşı') : en ? 'Move left' : 'Sola taşı'}
          </button>
        )}
        <button
          type="button"
          className="gp-quiet gp-close"
          aria-label={en ? 'Close' : 'Kapat'}
          onClick={done}
        >
          <IconClose size={18} />
        </button>
      </header>
      {settings}
      <footer className="gp-line">
        {!live && (
          <span>
            {en
              ? 'Saved for this account in this browser.'
              : 'Bu tarayıcıda hesabın için saklanır.'}
          </span>
        )}
        {switchView}
        <button type="button" className="gp-done" onClick={done}>
          {en ? 'Done' : 'Tamam'}
        </button>
      </footer>
    </dialog>,
    document.body,
  )
}
