import { useRef } from 'react'

// Bazı tarayıcılarda son Enter olayından önce compositionend gelir (keyCode 229).
export default function useImeKeyDown(onKeyDown) {
  const composing = useRef(false)
  const reset = () => {
    composing.current = false
  }
  return {
    onCompositionStart: () => {
      composing.current = true
    },
    onCompositionEnd: reset,
    onFocusCapture: reset,
    onKeyDown: (e) => {
      if (
        e.key === 'Enter' &&
        (composing.current || e.nativeEvent.isComposing || e.keyCode === 229)
      ) {
        e.stopPropagation()
        return
      }
      onKeyDown(e)
    },
  }
}
