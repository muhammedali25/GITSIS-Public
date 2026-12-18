// ============================================================================
//  useDialogs.jsx — Promise tabanli onay / istem yardimcilari.
//    const { ask, dialog } = useConfirm()
//    if (!(await ask({ message, confirmLabel }))) return   ... {dialog}
//    const { ask, dialog } = usePrompt()
//    const name = await ask({ title, label })   // null = vazgecildi
//  window.confirm / window.prompt yerine (gomulu tarayicilarda calismaz).
// ============================================================================
import { useCallback, useRef, useState } from 'react'
import { ConfirmModal, PromptModal } from '../components/common/ConfirmModal.jsx'

export function useConfirm() {
  const [state, setState] = useState(null)
  const resolver = useRef(null)
  const ask = useCallback(
    (opts = {}) =>
      new Promise((resolve) => {
        resolver.current = resolve
        setState(opts)
      }),
    [],
  )
  const finish = (value) => {
    const r = resolver.current
    resolver.current = null
    setState(null)
    r?.(value)
  }
  const dialog = (
    <ConfirmModal
      open={Boolean(state)}
      {...(state || {})}
      onConfirm={() => finish(true)}
      onClose={() => finish(false)}
    />
  )
  return { ask, dialog }
}

export function usePrompt() {
  const [state, setState] = useState(null)
  const resolver = useRef(null)
  const ask = useCallback(
    (opts = {}) =>
      new Promise((resolve) => {
        resolver.current = resolve
        setState(opts)
      }),
    [],
  )
  const finish = (value) => {
    const r = resolver.current
    resolver.current = null
    setState(null)
    r?.(value)
  }
  const dialog = (
    <PromptModal
      open={Boolean(state)}
      {...(state || {})}
      onSubmit={(v) => finish(v)}
      onClose={() => finish(null)}
    />
  )
  return { ask, dialog }
}
