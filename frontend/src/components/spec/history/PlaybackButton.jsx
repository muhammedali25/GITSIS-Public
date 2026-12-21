import { useId } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import { prefersReducedMotion } from '../../../utils/motion.js'
import './versionMotion.css'

export default function PlaybackButton({ playback }) {
  const { lang } = useLang()
  const en = lang === 'en'
  const countId = useId()
  const { available, button, playing, toggle, index, total, duration } = playback
  if (!available) return null
  const label = playing
    ? en
      ? 'Pause Playback'
      : 'Oynatmayı Duraklat'
    : en
      ? 'Play Saved Changes'
      : 'Kayıtlı Değişiklikleri Oynat'
  return (
    <button
      type="button"
      ref={button}
      className="ui-focus relative inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md bg-ui-accent-soft px-2 py-1.5 text-xs font-semibold text-ui-accent-soft-fg"
      aria-label={label}
      aria-describedby={countId}
      title={label}
      onClick={toggle}
    >
      <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
        <path d={playing ? 'M2 1h3v10H2zM7 1h3v10H7z' : 'M2 1l9 5-9 5z'} />
      </svg>
      <span className="hidden min-w-16 sm:inline">
        {playing ? (en ? 'Pause' : 'Duraklat') : en ? 'Play' : 'Oynat'}
      </span>
      <span
        id={countId}
        className="whitespace-nowrap text-right tabular-nums"
        style={{ minWidth: 2 * String(total).length + 3 + 'ch' }}
      >
        {index < 0 ? '–' : index + 1} / {total}
      </span>
      {duration > 0 && !prefersReducedMotion() && (
        <span
          key={index}
          className="gs-playback-progress"
          aria-hidden="true"
          style={{ animationDuration: duration + 'ms' }}
        />
      )}
    </button>
  )
}
