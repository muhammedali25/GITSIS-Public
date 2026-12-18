// ============================================================================
//  opsQueue.js — Ayıklama kararlarının otomatik kaydı (PATCH /ingestions/:id/candidates).
//  Saf JS (React yok), testlenebilir:
//   - ops birikir, `delay` ms sessizlikten sonra TEK istekte (en çok 2000 işlem) gönderilir,
//     aynı adaya ardışık `set`ler birleştirilir;
//   - aynı anda yalnız bir istek uçuşta; sonrakiler sırayla, güncel `version` ile gider;
//   - birleştirme/bölme (yapısal) bekleyen işlemlerin ardına eklenir ve gecikmeden gönderilir;
//   - VERSION_CONFLICT -> 'conflict'; kaydedilmeyen işlemler kullanıcı yeniden okuyana kadar bekler;
//   - diğer hata -> 'error'; başarısız yığın aynı sırada açık yeniden denemeyi bekler.
// ============================================================================
import { coalesceOps, isStructuralOp } from '../chainUtils.js'

export const MAX_OPS_PER_REQUEST = 2000

export function createOpsQueue({
  send, // (ops, expectedVersion) => Promise<Proposal>
  getVersion, // () => number
  onSaved, // (proposal, { idle }) => void   idle: kuyruk boş mu
  onStatus, // ('saved' | 'saving' | 'error' | 'conflict', err?) => void
  delay = 350,
}) {
  let pending = []
  let timer = null
  let inflight = null
  let failure = null

  const setStatus = (s, e) => onStatus?.(s, e)

  const drain = () => {
    if (inflight) return inflight
    if (failure) return Promise.resolve(false)
    if (!pending.length) return Promise.resolve(true)
    inflight = (async () => {
      while (pending.length) {
        const batch = coalesceOps(pending.splice(0, MAX_OPS_PER_REQUEST))
        setStatus('saving')
        try {
          const res = await send(batch, getVersion())
          onSaved?.(res, { idle: pending.length === 0 })
        } catch (e) {
          pending = [...batch, ...pending]
          failure = { code: e?.code }
          setStatus(e?.code === 'VERSION_CONFLICT' ? 'conflict' : 'error', e)
          return false
        }
      }
      setStatus('saved')
      return true
    })().finally(() => {
      inflight = null
    })
    return inflight
  }

  const schedule = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      drain()
    }, delay)
  }

  return {
    /** Karar/metin işlemleri: gecikmeli, birleştirilmiş gönderim. */
    push(ops) {
      const list = Array.isArray(ops) ? ops : [ops]
      if (list.some(isStructuralOp)) throw new Error('structural ops go through pushNow')
      pending.push(...list)
      if (!failure) {
        setStatus('saving')
        schedule()
      }
    },
    /** Yapısal işlem (merge/split): öncekileri bekler, sonra hemen gönderir. */
    async pushNow(ops) {
      if (failure) return false
      const list = Array.isArray(ops) ? ops : [ops]
      pending.push(...list)
      return this.flush()
    },
    /** Bekleyen her şeyi bekler. Kaydedilmemiş bir yığın varsa false. */
    async flush() {
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
      while (pending.length || inflight) {
        if (!(await drain())) return false
      }
      return !failure
    },
    /** Sürüm değişikliği yeniden okuma gerektirir; diğer yığınlar aynı sırada yeniden denenir. */
    retry() {
      if (failure?.code === 'VERSION_CONFLICT') return Promise.resolve(false)
      failure = null
      return this.flush()
    },
    hasPending: () => pending.length > 0 || Boolean(inflight),
    /** Kuyruğu atar (sayfadan çıkış, yeniden okuma). */
    reset() {
      pending = []
      failure = null
      if (timer) clearTimeout(timer)
      timer = null
    },
    /**
     * Sayfadan çıkış: bekleyen kararlar atılmaz, son kez gönderilir (yanıt işlenmez ya da
     * bağlı olmayan bileşene gider; React bunu yok sayar). StrictMode çift efektinde de güvenlidir.
     */
    dispose() {
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
      if (pending.length) drain()
    },
  }
}
