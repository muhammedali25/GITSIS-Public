// ============================================================================
//  requestActivity.js — Uçuştaki API isteklerinin sayısı (apiClient sayar). Açılışta proje
//  koleksiyonlarını (büyük listeler) sayfanın kendi istekleri bitene dek ertelemek için:
//  `whenRequestsIdle()` istek kalmayınca (kısa bir sessizlikten sonra) ya da üst sınırda çözülür.
//  Hiçbir veri tutmaz; yalnız zamanlama bilgisidir.
// ============================================================================

let inflight = 0
let lastActivity = 0

export function beginRequest() {
  inflight += 1
  lastActivity = Date.now()
}

export function endRequest() {
  inflight = Math.max(0, inflight - 1)
  lastActivity = Date.now()
}

export const inflightRequests = () => inflight

/** İstek kalmayınca (`quietMs` sessizlikten sonra) ya da en geç `maxMs` sonra çözülür. */
export function whenRequestsIdle({ quietMs = 60, maxMs = 2500 } = {}) {
  const start = Date.now()
  return new Promise((resolve) => {
    const tick = () => {
      const now = Date.now()
      if ((inflight === 0 && now - lastActivity >= quietMs) || now - start >= maxMs) resolve()
      else setTimeout(tick, Math.max(10, Math.min(quietMs, 25)))
    }
    // İlk denetim, bu çizimde açılan isteklerin sayıma girmesinden (mikro görevler) sonra.
    setTimeout(tick, 0)
  })
}

/** Testler için. */
export function resetRequestActivity() {
  inflight = 0
  lastActivity = 0
}
