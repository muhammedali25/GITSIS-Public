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
  const mode = saved('gitsis_theme')
  const dark =
    mode !== 'light' && mode !== 'dark'
      ? (window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ?? true)
      : mode !== 'light'
  root.classList.toggle('dark', dark)
  const palette = saved('gitsis_ui:anon:palette')
  root.dataset.palette =
    palette == null || palette === '"modern"' ? 'modern' : palette === '"axis"' ? 'axis' : 'classic'
  if (root.dataset.palette === 'modern') {
    const key = saved('gitsis_ui:anon:modernPattern')
    root.dataset.pattern =
      ['ufuk', 'ipek', 'kutup', 'yorunge', 'kanyon', 'tepeler', 'sis', 'kesit'].find(
        (p) => JSON.stringify(p) === key,
      ) ?? 'ufuk'
  } else delete root.dataset.pattern
  // Biçim dosyası gelene kadar boş pencere de aynı renkte kalır.
  const scheme = document.createElement('meta')
  scheme.name = 'color-scheme'
  scheme.content = dark ? 'dark' : 'light'
  document.head.append(scheme)
}
