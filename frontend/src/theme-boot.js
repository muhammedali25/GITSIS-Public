// İlk kare son oturumun temasıyla çizilsin: biçim dosyaları ve uygulama yüklenmeden önce, sayfanın
// başında ayrı betik olarak çalışır (vite.config.js). Anahtarlar AppContext.jsx ile uiPrefs.js'indir.
{
  const root = document.documentElement
  const saved = (key) => {
    try {
      return localStorage.getItem(key)
    } catch {
      return null
    }
  }
  const dark = saved('gitsis_theme') !== 'light'
  root.classList.toggle('dark', dark)
  root.dataset.palette = saved('gitsis_ui:anon:palette') === '"modern"' ? 'modern' : 'classic'
  // Biçim dosyası gelene kadar boş pencere de aynı renkte kalır.
  const scheme = document.createElement('meta')
  scheme.name = 'color-scheme'
  scheme.content = dark ? 'dark' : 'light'
  document.head.append(scheme)
}
