// İş gerçekten olunca oynayan simge (utils/ortakAn.js). `state`: kalıcı durum; ilk çizimde
// hareketsizdir. `signal`: tek seferlik sonuç (useOutcomeSignal.js). `playOnMount`: görünür görünmez oynar.
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import motor from '../../utils/anMotoru.js'
import { prefersReducedMotion } from '../../utils/motion.js'
import { oa6Stop } from '../../utils/sharedIconMotion.js'

// Onay işareti gösteren simgeler kısa süre sonra eski hâline döner.
const GERI = new Set(['kopya', 'indir'])
// Üstüne gelme hareketi, yerini alan simgedekiyle aynı kalsın (utils/iconMotion.js).
const USTUNDE = {
  cop: { move: '- - - lid' },
  kopya: { move: '- down' },
  indir: { move: 'down' },
  yenile: { oa6: 'sync' },
  suzgec: { move: 'sift sift sift' },
  bag: { move: 'join-r join-l' },
  kilit: { move: 'shut' },
  goz: { move: 'blink blink' },
}

function uygula(kutu, durum, sakin = false) {
  const kok = document.documentElement
  const onceki = kok.dataset.otHareket
  if (sakin || !kutu.animate || prefersReducedMotion()) kok.dataset.otHareket = 'az'
  kutu.getAnimations ||= () => []
  const bitti = motor.oynat(kutu, durum)
  clearTimeout(kutu.__birak)
  if (onceki === undefined) delete kok.dataset.otHareket
  else kok.dataset.otHareket = onceki
  return bitti
}

export default function OutcomeIcon({
  an,
  state,
  signal,
  playOnMount = false,
  size = 16,
  className = '',
}) {
  const ref = useRef(null)
  const zaman = useRef(null)
  const durum = useRef(playOnMount ? !state : state)
  // Kayıt formu yeniden kurduysa az önceki sonuç yeni simgede oynar.
  const isaret = useRef(Date.now() - signal?.at < 1500 ? null : signal)

  const oyna = useCallback(
    (yeni) => {
      const kutu = ref.current
      oa6Stop(kutu.firstElementChild)
      kutu.setAttribute('data-still', '')
      uygula(kutu, yeni).then(() => kutu.removeAttribute('data-still'))
      clearTimeout(zaman.current)
      if (yeni && GERI.has(an)) zaman.current = setTimeout(() => uygula(kutu, false), 1500)
    },
    [an],
  )

  useLayoutEffect(() => {
    const kutu = ref.current
    motor.hazirla(kutu.parentNode)
    Object.assign(kutu.firstElementChild.dataset, USTUNDE[an])
    if (durum.current && an !== 'yenile') uygula(kutu, true, true)
    return () => {
      clearTimeout(zaman.current)
      kutu.getAnimations?.({ subtree: true }).forEach((a) => a.cancel())
    }
  }, [an])

  useEffect(() => {
    if (state === undefined || state === durum.current) return
    durum.current = state
    oyna(state)
  }, [state, oyna])

  useEffect(() => {
    if (signal === isaret.current) return
    isaret.current = signal
    if (!signal) return
    // Aynı sonuç art arda da oynasın diye önce ters duruma hareketsiz alınır.
    if (an !== 'yenile') uygula(ref.current, !signal.value, true)
    oyna(Boolean(signal.value))
  }, [signal, an, oyna])

  return (
    <span
      ref={ref}
      className={`ot-an ${className}`}
      data-an={an}
      aria-hidden="true"
      style={{ '--an-boy': `${size}px` }}
    />
  )
}
