// Yazıcı simgesi: durağan çizim ve baskı hareketi.
// Kâğıt içeri girer, alttan yeni sayfa çıkar ve satırları yazılır. Süreyi hız ayarı (ortakHiz) çarpar.
export const yaziciSvg = (no) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
<defs><clipPath id="ot-yz-ust${no}"><path d="M0 0h24v8H0z"/></clipPath><clipPath id="ot-yz-alt${no}"><path d="M0 13h24v11H0z"/></clipPath></defs>
<g clip-path="url(#ot-yz-ust${no})"><path data-p="giren" d="M7 9V4.5A1.5 1.5 0 0 1 8.5 3h7A1.5 1.5 0 0 1 17 4.5V9"/></g>
<path d="M7 17H6a3 3 0 0 1-3-3v-3a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v3a3 3 0 0 1-3 3h-1"/>
<path data-p="isik" class="ot-yazici__isik" d="M17.7 10.6h.01"/>
<path d="M7 13h10"/>
<g clip-path="url(#ot-yz-alt${no})"><g data-p="cikan"><path d="M7 12v7.5A1.5 1.5 0 0 0 8.5 21h7a1.5 1.5 0 0 0 1.5-1.5V12"/><g stroke-width="1.25"><path data-p="satir" pathLength="1" d="M9.8 15.9h4.4"/><path data-p="satir" pathLength="1" d="M9.8 18.2h2.6"/></g></g></g></svg>`.replace(
    />\n</g,
    '><',
  )

// Süren hareketi keser, baştan oynatır; başlayan hareketleri döndürür.
export function yaziciOynat(e) {
  if (!e?.getAnimations) return []
  e.getAnimations({ subtree: true }).forEach((a) => a.cancel())
  const p = (ad) => [...e.querySelectorAll(`[data-p="${ad}"]`)],
    y = (n) => `translateY(${n}px)`
  const sure = 1050,
    h = []
  /* Kâğıt içeri girer, ardından yenisi yerine gelir. */
  h.push(
    p('giren')[0].animate(
      [
        { transform: y(0), offset: 0 },
        { transform: y(7), offset: 0.42, easing: 'step-end' },
        { transform: y(-7), offset: 0.74, easing: 'cubic-bezier(.2,.7,.25,1)' },
        { transform: y(0), offset: 1 },
      ],
      { duration: sure, easing: 'cubic-bezier(.45,0,.4,1)' },
    ),
  )
  /* Eski sayfa aşağı kayıp silinir; yenisi yuvadan üç adımda çıkar. */
  h.push(
    p('cikan')[0].animate(
      [
        { transform: y(0), opacity: 1, offset: 0 },
        { transform: y(4), opacity: 0, offset: 0.2, easing: 'step-end' },
        { transform: y(-9.5), opacity: 1, offset: 0.3 },
        { transform: y(-6), offset: 0.46 },
        { transform: y(-5.6), offset: 0.52 },
        { transform: y(-2.4), offset: 0.68 },
        { transform: y(-2), offset: 0.74 },
        { transform: y(0.35), offset: 0.9 },
        { transform: y(0), opacity: 1, offset: 1 },
      ],
      { duration: sure, easing: 'ease-out' },
    ),
  )
  p('satir').forEach((s, i) =>
    h.push(
      s.animate(
        [
          { strokeDasharray: '1', strokeDashoffset: 0, offset: 0, easing: 'step-end' },
          { strokeDasharray: '1', strokeDashoffset: 1, offset: 0.25 },
          { strokeDasharray: '1', strokeDashoffset: 1, offset: 0.5 + i * 0.16 },
          { strokeDasharray: '1', strokeDashoffset: 0, offset: 0.74 + i * 0.2 },
          { strokeDasharray: '1', strokeDashoffset: 0, offset: 1 },
        ],
        { duration: sure },
      ),
    ),
  )
  h.push(
    p('isik')[0].animate(
      [
        { opacity: 0.35 },
        { opacity: 1, offset: 0.25 },
        { opacity: 0.35, offset: 0.5 },
        { opacity: 1, offset: 0.75 },
        { opacity: 1 },
      ],
      { duration: sure },
    ),
  )
  return h
}
