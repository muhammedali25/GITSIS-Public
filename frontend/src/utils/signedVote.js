// ============================================================================
//  signedVote.js — Oy uclari icin elektronik imza + dort-goz protokolu.
//
//  Backend sozlesmesi:
//    403 { code: 'FOUR_EYES' }          -> kullanici kaydin yazari/son degistireni;
//                                          onaylayamaz (acik mesaj gosterilir).
//    401 { code: 'SIGNATURE_REQUIRED' } -> parola istenir; AYNI oy `password`
//                                          govdesiyle tekrar gonderilir.
//    401 { code: 'SIGNATURE_INVALID' }  -> yanlis parola; istem acik kalir.
//
//  Parola YALNIZCA istem bileseninin yerel state'inde yasar ve tekrar
//  gonderim kapanisinda (closure) tutulur; hicbir yerde saklanmaz.
//
//  Istem arayuzu (modal) <SignatureHost/> tarafindan kaydedilir; kayit yoksa
//  (ornegin testlerde) hata oldugu gibi yukari firlatilir.
// ============================================================================

let ui = null

/** <SignatureHost/> kendini kaydeder: { prompt(info, submit), t }. Geri donus: kaldirici. */
export function registerSignatureUi(next) {
  ui = next
  return () => {
    if (ui === next) ui = null
  }
}

function withMessage(err, message) {
  if (!message) return err
  const e = new Error(message)
  e.status = err.status
  e.code = err.code
  e.data = err.data
  return e
}

function translateFourEyes(err) {
  if (err?.code === 'FOUR_EYES') return withMessage(err, ui?.t?.('approval.fourEyes'))
  return err
}

/** Oyun anlami: 'approve' | 'reject' | 'changes' | 'withdraw'. */
export function voteMeaning(body, { reject = false } = {}) {
  if (reject || body?.decision === 'reject') return 'reject'
  if (body?.action === 'withdraw') return 'withdraw'
  if (body?.decision === 'changes') return 'changes'
  return 'approve'
}

/**
 * `call(body)` oy istegini calistirir; imza istenirse parola istemi acar ve
 * ayni govdeyi `password` ile tekrar gonderir.
 * info: { entityType, entityId, meaning }
 */
export async function runSignedVote(call, body, info) {
  try {
    return await call(body)
  } catch (e) {
    if (e?.code === 'FOUR_EYES') throw translateFourEyes(e)
    if (e?.code !== 'SIGNATURE_REQUIRED' || !ui) throw e
  }
  return ui.prompt(info, async (password) => {
    try {
      return await call({ ...body, password })
    } catch (e) {
      throw translateFourEyes(e)
    }
  })
}
