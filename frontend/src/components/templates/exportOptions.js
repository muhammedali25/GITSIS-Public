// Şablonlu Word ve şablon kullanmayan çıktılar aynı sunucu yolunu paylaşır.
import { profileOverrides, profileToForm } from '../../utils/templateUtils.js'
import { runDocumentExport } from './exportRun.js'

export function exportForm(profile, defaults) {
  const form = profileToForm(profile, defaults)
  // Eski 'none' değerini sunucudaki zorunlu alt bantla aynı göster.
  if (form.bannerPosition === 'none') form.bannerPosition = 'footer'
  return form
}

export function wordOverrides(form, saved) {
  const changes = profileOverrides(form, saved)
  // Sayfa tercihleri ayrı saklanır. Otomatik şablona geçilince taşınmaz.
  for (const key of ['pageSize', 'orientation', 'marginMm', 'sections']) delete changes[key]
  return changes
}

export function plainOverrides(include, language, testsDenied) {
  const selected = include.filter((key) => key !== 'tests' || !testsDenied)
  const changes = {}
  if (language === 'en') changes.lang = 'en'
  // Sunucu varsayılanı. Boş dizi de açık seçimdir.
  if (selected.length !== 2 || !selected.includes('tests') || !selected.includes('links'))
    changes.include = selected
  return changes
}

export async function runOptionsExport(opts, page, t, review, onDownloadProgress) {
  return runDocumentExport(
    page ? { ...opts, overrides: { ...opts.overrides, ...page } } : opts,
    t,
    review,
    onDownloadProgress,
  )
}
