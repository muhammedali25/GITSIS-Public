/* Ortak tema: iş gerçekten olunca oynayan simgeler. Üstüne gelme hareketi değildir; başarıda çağrılır.
   <span class="ot-an" data-an="cop"></span>, OrtakAn.oynat(öğe, durum). Durum: true (oldu / kapalı / bağlı / açık) ya da false (geri).
   Son görünüş kalıcıdır; hareket azaltılmışsa hareketsiz yazılır. */
(function (kok) {
  'use strict';
  const d = document, html = d.documentElement, az = kok.matchMedia('(prefers-reduced-motion: reduce)');
  const sakin = () => d.hidden || az.matches || html.dataset.otHareket === 'az';
  const YAY = 'cubic-bezier(.3,1.45,.5,1)', YUMUSAK = 'cubic-bezier(.2,.7,.25,1)';
  const ciz = (ad, yol) => `<path data-p="${ad}" pathLength="1" d="${yol}"/>`;
  const t = (x, y, r = 0) => `translate(${x}px,${y}px) rotate(${r}deg)`;
  /* Boşluk çizgiden uzun ve kayma 1'i az aşar: yuvarlak uç, boş çizgide nokta bırakmaz. */
  const BOS = 1.02, cizgi = (a, b) => [a, b].map(n => ({ strokeDasharray: '1 2', strokeDashoffset: n ? BOS : 0 }));

  /* o(ad, kareler, süre, seçenek): kareleri oynatır, son kareyi öğeye yazar. */
  const SIMGE = {
    cop: { ilk: false,
      cizim: '<g data-p="kagit" opacity="0"><path d="M9.6 1.6h4.8v5.2H9.6z"/></g><path d="M6 8.5l.8 10.6A2 2 0 0 0 8.8 21h6.4a2 2 0 0 0 2-1.9L18 8.5"/><g data-p="ic"><path d="M10.2 12v5M13.8 12v5"/></g><g data-p="kapak" style="transform-origin:19.5px 7px"><path d="M4.5 7h15M9.5 7V5.2A1.2 1.2 0 0 1 10.7 4h2.6a1.2 1.2 0 0 1 1.2 1.2V7"/></g>',
      oyna(o, oldu) {
        o('kapak', [{ transform: t(0, 0) }, { transform: t(0, -.5, 60), offset: .22 }, { transform: t(0, -.5, 60), offset: .62, easing: 'cubic-bezier(.5,0,.9,.6)' }, { transform: t(0, 0, -3), offset: .82 }, { transform: t(0, 0) }], 820);
        const y = [{ transform: t(0, -1), opacity: 0 }, { transform: t(0, 0), opacity: 1, offset: .25, easing: 'cubic-bezier(.5,0,.8,.5)' }, { transform: t(0, 11.5, 8), opacity: 1, offset: .62 }, { transform: t(0, 12, 8), opacity: 0, offset: .7 }, { transform: t(0, 12), opacity: 0 }];
        o('kagit', oldu ? y : [{ transform: t(0, 11.5), opacity: 0 }, { transform: t(0, 11), opacity: 1, offset: .25, easing: YUMUSAK }, { transform: t(0, 0, -6), opacity: 1, offset: .6 }, { transform: t(0, -1), opacity: 0, offset: .8 }, { transform: t(0, -1), opacity: 0 }], 820);
        o('ic', [{ opacity: 1 }, { opacity: 0, offset: .25 }, { opacity: 0, offset: .68 }, { opacity: 1 }], 820);
      } },
    kopya: { ilk: false,
      cizim: '<path d="M8 16H6.5A2.5 2.5 0 0 1 4 13.5v-7A2.5 2.5 0 0 1 6.5 4h7A2.5 2.5 0 0 1 16 6.5V8"/><g data-p="on"><rect x="8" y="8" width="12" height="12" rx="2.5"/></g>' + ciz('onay', 'M11 14.3l2.1 2.1 3.9-4.5'),
      oyna(o, oldu) {
        if (oldu) o('on', [{ transform: t(-4, -4) }, { transform: t(.6, .6), offset: .7 }, { transform: t(0, 0) }], 300, { easing: YUMUSAK });
        o('onay', oldu ? cizgi(1, 0) : cizgi(0, 1), oldu ? 260 : 180, { delay: oldu ? 200 : 0 });
      }, birak: 1500 },
    kilit: { ilk: false,
      cizim: '<g data-p="kol"><path d="M8 11.5V7.5a4 4 0 0 1 8 0v4"/></g><g data-p="govde"><rect x="5" y="11" width="14" height="10" rx="3"/><path d="M12 15v2"/></g>',
      baslangic: { kol: { transform: t(0, -3) } },
      oyna(o, kapali) {
        o('kol', kapali ? [{ transform: t(0, -3) }, { transform: t(0, -4), offset: .3 }, { transform: t(0, .7), offset: .62 }, { transform: t(0, 0) }] : [{ transform: t(0, 0) }, { transform: t(0, .5), offset: .2 }, { transform: t(0, -3.8), offset: .7 }, { transform: t(0, -3) }], 420);
        o('govde', [{ transform: t(0, 0) }, { transform: t(0, 0), offset: .5 }, { transform: t(0, kapali ? .9 : -.4), offset: .66 }, { transform: t(0, 0) }], 480);
      } },
    bag: { ilk: false,
      cizim: '<g data-p="bir"><path d="M10 13.5a4.2 4.2 0 0 0 6.2.300l2.7-2.7a4.2 4.2 0 0 0-5.9-5.9l-1.3 1.3"/></g><g data-p="iki"><path d="M14 10.5a4.2 4.2 0 0 0-6.2-.3l-2.7 2.7a4.2 4.2 0 0 0 5.9 5.9l1.3-1.3"/></g>' + '<g data-p="kivil" opacity="0" stroke-width="1.5"><path d="M8.2 5V3.2M5 8.2H3.2M15.8 19v1.8M19 15.8h1.8"/></g>',
      baslangic: { bir: { transform: t(2.3, -2.3) }, iki: { transform: t(-2.3, 2.3) } },
      oyna(o, bagli) {
        const yol = n => bagli ? [{ transform: t(2.3 * n, -2.3 * n) }, { transform: t(2.9 * n, -2.9 * n), offset: .25, easing: 'cubic-bezier(.5,0,.8,.5)' }, { transform: t(-.8 * n, .8 * n), offset: .65 }, { transform: t(0, 0) }] : [{ transform: t(0, 0) }, { transform: t(-.6 * n, .6 * n), offset: .25 }, { transform: t(2.9 * n, -2.9 * n), offset: .7 }, { transform: t(2.3 * n, -2.3 * n) }];
        o('bir', yol(1), 460); o('iki', yol(-1), 460);
        o('kivil', [{ opacity: 0 }, { opacity: 0, offset: .45 }, { opacity: 1, offset: .6 }, { opacity: 0 }], 620);
      } },
    indir: { ilk: false, renk: true,
      cizim: '<g data-p="ok"><path d="M12 3.5v11M7.5 10l4.5 4.5 4.5-4.5"/></g><path d="M4 20h16" opacity=".35"/>' + ciz('dolu', 'M4 20h16') + ciz('onay', 'M7.5 10.5l3.3 3.3 6-7'),
      baslangic: { dolu: { strokeDasharray: '1 2', strokeDashoffset: BOS } },
      oyna(o, oldu) {
        if (!oldu) { o('onay', cizgi(0, 1), 180); o('dolu', [{ opacity: 1, strokeDashoffset: 0 }, { opacity: 0, strokeDashoffset: 0, offset: .99 }, { opacity: 1, strokeDashoffset: BOS }], 220); o('ok', [{ transform: t(0, -5), opacity: 0 }, { transform: t(0, 0), opacity: 1 }], 220, { delay: 120, easing: YUMUSAK }); return; }
        ilerle(o.oge, 1);
        o('ok', [{ transform: t(0, 0), opacity: 1 }, { transform: t(0, -1.5), offset: .2, opacity: 1, easing: 'cubic-bezier(.5,0,.9,.6)' }, { transform: t(0, 6), opacity: 0 }], 320);
        o('onay', cizgi(1, 0), 280, { delay: 300 });
      }, birak: 1500 },
    yenile: { ilk: true, anlik: true,
      cizim: '<g data-p="hepsi" style="transform-origin:12px 12px"><path d="M20 11A8 8 0 0 0 5.7 6.7L4 8.5M4 4v4.5h4.5M4 13a8 8 0 0 0 14.3 4.3l1.7-1.8M20 20v-4.5h-4.5"/></g>',
      oyna(o, oldu) {
        o('hepsi', oldu ? [{ transform: t(0, 0, 0) }, { transform: t(0, 0, 372), offset: .8 }, { transform: t(0, 0, 360) }] : [{ transform: t(0, 0, 0) }, { transform: t(0, 0, 150), offset: .45, stroke: 'var(--ot-tehlike-metin)' }, { transform: t(0, 0, -14), offset: .8, stroke: 'var(--ot-tehlike-metin)' }, { transform: t(0, 0, 0) }], 760, { easing: YUMUSAK });
      } },
    imza: { ilk: false,
      cizim: '<g data-p="kalem"><path d="M16.2 3.8a1.9 1.9 0 0 1 2.7 2.7l-7.6 7.6-3.6.9.900-3.6z"/></g>' + ciz('yazi', 'M3.5 20c1.6-3 3-3.6 3.3-2.2.3 1.5 1 2.2 2.3.6 1-1.3 1.9-1.3 2.2 0 .4 1.4 1.5 1.3 2.5.3.900-.9 1.7-.4 2.2.4.500.7 1.8.900 4.5.400'),
      oyna(o, oldu) {
        if (!oldu) { o('yazi', cizgi(0, 1), 240); return; }
        o('kalem', [{ transform: t(0, 0) }, { transform: t(-4.5, 4.6), offset: .16 }, { transform: t(-1.5, 2.6), offset: .3 }, { transform: t(.5, 4.6), offset: .42 }, { transform: t(3, 2.9), offset: .56 }, { transform: t(5.5, 4.6), offset: .7 }, { transform: t(7.5, 3.6), offset: .82 }, { transform: t(0, 0) }], 900);
        o('yazi', cizgi(1, 0), 560, { delay: 140, easing: 'linear' });
      } },
    suzgec: { ilk: false, renk: true,
      cizim: '<g data-p="ust" style="transform-origin:12px 7px"><path d="M4 7h16"/></g><g data-p="orta" style="transform-origin:12px 12px"><path d="M7 12h10"/></g><g data-p="alt" style="transform-origin:12px 17px"><path d="M10 17h4"/></g><path data-p="nokta" class="ot-an__vurgu" opacity="0" d="M19 17h.01" stroke-width="4.5"/>',
      oyna(o, etkin) {
        [['ust', .7], ['orta', .62], ['alt', .5]].forEach(([p, n], i) => {
          const a = { transform: 'scaleX(1)' }, b = { transform: `scaleX(${n})` };
          o(p, etkin ? [a, { transform: `scaleX(${n - .14})`, offset: .65 }, b] : [b, { transform: 'scaleX(1.08)', offset: .65 }, a], 340, { delay: i * 50, easing: YUMUSAK });
        });
        o('nokta', etkin ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }], 160, { delay: etkin ? 300 : 0 });
      } },
    goz: { ilk: false,
      cizim: '<path data-p="ust" d="M2.5 12C6 17 18 17 21.5 12"/><path data-p="alt" d="M2.5 12C6 17 18 17 21.5 12"/><g data-p="bebek" style="transform-origin:12px 12px"><circle cx="12" cy="12" r="2.9"/></g><g data-p="kirpik"><path d="M5.5 14.5L4 17M12 15.8v2.7M18.5 14.5L20 17"/></g>',
      baslangic: { bebek: { transform: 'scale(0)' } },
      oyna(o, acik) {
        const K = 'path("M2.5 12C6 17 18 17 21.5 12")', U = 'path("M2.5 12C6 4.8 18 4.8 21.5 12")', A = 'path("M2.5 12C6 19.2 18 19.2 21.5 12")';
        o('ust', acik ? [{ d: K }, { d: U }] : [{ d: U }, { d: K }], acik ? 340 : 240, { easing: acik ? YAY : YUMUSAK });
        o('alt', acik ? [{ d: K }, { d: A }] : [{ d: A }, { d: K }], acik ? 340 : 240, { easing: YUMUSAK });
        o('bebek', acik ? [{ transform: 'scale(0)' }, { transform: 'scale(1)' }] : [{ transform: 'scale(1)' }, { transform: 'scale(0)' }], 220, { delay: acik ? 120 : 0, easing: acik ? YAY : YUMUSAK });
        o('kirpik', acik ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 0 }, { opacity: 1 }], 120, { delay: acik ? 0 : 150 });
      } },
  };

  function kur(e) {
    const s = SIMGE[e.dataset.an];
    if (!s || e.firstElementChild) return;
    e.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${s.cizim}</svg>`;
    e.querySelectorAll('[data-p="onay"], [data-p="yazi"]').forEach(x => Object.assign(x.style, { strokeDasharray: '1 2', strokeDashoffset: BOS }));
    for (const [p, stil] of Object.entries(s.baslangic || {})) Object.assign(e.querySelector(`[data-p="${p}"]`).style, stil);
    e.__durum = s.ilk;
  }
  /* durum verilmezse tersine döner. Söz, hareket bitince çözülür. */
  function oynat(e, durum) {
    kur(e);
    const s = SIMGE[e.dataset.an];
    if (!s) return Promise.resolve();
    const yeni = durum ?? (s.anlik ? true : !e.__durum);
    if (!s.anlik && yeni === e.__durum) return Promise.resolve();
    e.__durum = s.anlik ? s.ilk : yeni;
    clearTimeout(e.__birak);
    e.getAnimations({ subtree: true }).forEach(a => a.cancel());
    const h = [], dur = sakin();
    const o = (p, kareler, duration, secenek = {}) => {
      const x = e.querySelector(`[data-p="${p}"]`), { offset, easing, ...son } = kareler.at(-1);
      if (!dur) h.push(x.animate(kareler, { duration, fill: 'backwards', ...secenek }));
      if (!s.anlik) Object.assign(x.style, son);
    };
    o.oge = e;
    s.oyna(o, yeni);
    /* Onay işareti gösteren simge kısa süre sonra eski hâline döner; bekleme hız ayarına bağlı değildir. */
    if (s.birak && yeni) e.__birak = setTimeout(() => oynat(e, false), s.birak);
    return Promise.allSettled(h.map(a => a.finished));
  }
  /* Gerçek ilerleme (0-1): yalnız indir. */
  function ilerle(e, oran) {
    kur(e);
    const x = e.querySelector('[data-p="dolu"]');
    if (x) x.style.strokeDashoffset = BOS * (1 - Math.min(1, Math.max(0, oran)));
  }
  const hazirla = (alan = d) => alan.querySelectorAll('.ot-an').forEach(kur);
  kok.OrtakAn = Object.freeze({ hazirla, oynat, ilerle, ADLAR: Object.keys(SIMGE) });
  hazirla();
})(window);
