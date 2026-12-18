// İmza, yayım ve silme gibi işlemlerde tek satırlı alandaki Enter varsayılan
// düğmeye tıklamamalı. Düğmenin klavye ile etkinleştirilmesi ve form doğrulaması korunur.
export function explicitSubmit(submit) {
  return {
    onKeyDown(event) {
      if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
      const field = event.target
      if (field.tagName === 'INPUT' && !['submit', 'button'].includes(field.type)) {
        event.preventDefault()
      }
    },
    onSubmit(event) {
      event.preventDefault()
      if (event.nativeEvent.submitter) return submit(event)
    },
  }
}
