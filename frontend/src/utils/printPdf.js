/** İşaretli PDF'i görünmez çerçevede açar ve yazdırma penceresini gösterir. Açılamazsa hata verir. */
export function printPdf(blob, title = '') {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }))
    const frame = document.createElement('iframe')
    const remove = () => {
      frame.remove()
      URL.revokeObjectURL(url)
    }
    frame.title = title
    frame.tabIndex = -1
    frame.setAttribute('aria-hidden', 'true')
    // `display: none` çerçevede PDF görüntüleyicisi yüklenmez.
    frame.style.cssText = 'position:fixed;left:0;bottom:0;width:1px;height:1px;border:0;opacity:0'
    frame.onload = () => {
      try {
        frame.contentWindow.focus()
        frame.contentWindow.print()
        // Pencere kapanınca haber gelmez. Çerçeve, yazdırma sürerken silinmesin diye bekler.
        setTimeout(remove, 10 * 60 * 1000)
        resolve()
      } catch (err) {
        remove()
        reject(err)
      }
    }
    frame.src = url
    document.body.appendChild(frame)
  })
}
