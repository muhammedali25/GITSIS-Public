// ============================================================================
//  SignatureHost.jsx — Oy akisindaki imza istemini (utils/signedVote.js) ekrana
//  baglar. Uygulama calisma alaninda BIR kez baglanir (AppProvider icinde).
//  Bekleyen istek yoksa hicbir sey cizmez; parola burada tutulmaz.
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import SignatureModal from './SignatureModal.jsx'
import { registerSignatureUi } from '../../utils/signedVote.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'

export default function SignatureHost() {
  const { t } = useLang()
  const { requirements, testCases } = useApp()
  const { currentUser } = useAuth()
  // { info, submit, resolve, reject }
  const [pending, setPending] = useState(null)
  const pendingRef = useRef(null)
  pendingRef.current = pending
  const tRef = useRef(t)
  tRef.current = t

  useEffect(
    () =>
      registerSignatureUi({
        t: (k) => tRef.current(k),
        prompt: (info, submit) =>
          new Promise((resolve, reject) => {
            // Eski bir istem acikken yenisi gelirse eskisi iptal edilir.
            pendingRef.current?.reject(
              Object.assign(new Error(tRef.current('signature.cancelled')), {
                code: 'SIGNATURE_CANCELLED',
              }),
            )
            setPending({ info, submit, resolve, reject })
          }),
      }),
    [],
  )

  const cancel = useCallback(() => {
    const p = pendingRef.current
    setPending(null)
    p?.reject(
      Object.assign(new Error(tRef.current('signature.cancelled')), {
        code: 'SIGNATURE_CANCELLED',
      }),
    )
  }, [])

  const submit = useCallback(async (password) => {
    const p = pendingRef.current
    if (!p) return
    try {
      const r = await p.submit(password)
      setPending(null)
      p.resolve(r)
    } catch (e) {
      // Yanlis parola: istem acik kalir (modal hatayi gosterir, yeniden dener).
      if (e?.code === 'SIGNATURE_INVALID' || e?.code === 'SIGNATURE_REQUIRED') throw e
      setPending(null)
      p.reject(e)
    }
  }, [])

  const info = pending?.info
  let record = ''
  if (info?.recordLabel) record = info.recordLabel
  else if (info) {
    const list = info.entityType === 'testcase' ? testCases : requirements
    const row = (list || []).find((r) => r.id === info.entityId)
    record = [row?.text_id, row?.title].filter(Boolean).join(' — ') || String(info.entityId)
  }

  return (
    <SignatureModal
      open={Boolean(pending)}
      signer={currentUser?.name || currentUser?.username || ''}
      record={record}
      meaning={info?.meaning || 'approve'}
      meaningLabel={info?.meaningLabel || null}
      title={info?.title || null}
      onSubmit={submit}
      onCancel={cancel}
    />
  )
}
