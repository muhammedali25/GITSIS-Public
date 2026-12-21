import { emitNotice } from '../../utils/notify.js'
import { copyToClipboard } from '../../utils/unsavedText.js'

export function visibleCodeAction(code, lang, label) {
  return (
    code && {
      key: 'copy-code',
      label,
      separatorBefore: true,
      onSelect: async () => {
        const ok = await copyToClipboard(code)
        const text =
          lang === 'en'
            ? ok
              ? 'Code copied.'
              : 'Could not copy the code.'
            : ok
              ? 'Kod kopyalandı.'
              : 'Kod kopyalanamadı.'
        emitNotice('toast.raw', ok ? 'success' : 'error', { text })
      },
    }
  )
}
