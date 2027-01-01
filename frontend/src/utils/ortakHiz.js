/* Ortak tema: animasyon hızı. Tek ayar bütün CSS animasyonlarını, geçişleri ve element.animate() çağrılarını çarpar;
   uygulamadaki hareketlere ayrıca dokunmak gerekmez. 1 = olağan, 2 = iki kat hızlı, .5 = yarı hız.
   Sonsuz dönenler (yükleniyor halkası) ve gece/gündüz geçişi etkilenmez. requestAnimationFrame ile çizenler OrtakHiz.sure(ms) kullanır. */
(function (kok) {
  'use strict';
  const d = document;
  let hiz = 1;
  function ayarla(a) {
    const t = a.effect?.getTiming?.();
    if (!t || t.iterations === Infinity || a.__otHiz === hiz || /^::view-transition/.test(a.effect.pseudoElement || '')) return;
    /* Hareketi kendisi hızlandıran kodun değerini koru: önceki çarpanı geri al, yenisini uygula. */
    a.playbackRate = a.playbackRate / (a.__otHiz || 1) * hiz;
    a.__otHiz = hiz;
  }
  const yakala = e => { if (hiz !== 1) e.target.getAnimations?.({ subtree: !!e.pseudoElement }).forEach(ayarla); };
  for (const t of ['animationstart', 'transitionrun']) d.addEventListener(t, yakala, true);
  const asil = Element.prototype.animate;
  Element.prototype.animate = function (...x) { const a = asil.apply(this, x); if (hiz !== 1) ayarla(a); return a; };
  function yaz(n) {
    n = Math.min(2, Math.max(.5, Number(n) || 1));
    if (n === hiz) return;
    hiz = n;
    d.getAnimations?.().forEach(ayarla);
  }
  kok.OrtakHiz = Object.freeze({ yaz, oku: () => hiz, sure: ms => ms / hiz });
  kok.OrtakTema?.dinle(a => yaz(a.hiz));
  if (kok.OrtakTema) yaz(kok.OrtakTema.oku().hiz);
})(window);
