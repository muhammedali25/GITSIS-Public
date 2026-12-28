// Only a response can confirm which uploaded version produced this particular file.
export function exportedVersion(file) {
  const version = file.headers?.['x-template-version']
  if (
    file.templateSource !== 'uploaded' ||
    typeof version !== 'string' ||
    !/^[1-9]\d*$/.test(version)
  )
    return null
  return Number.isSafeInteger(Number(version)) ? Number(version) : null
}

export function exportedTemplateLabel(file, t) {
  const version = exportedVersion(file)
  if (version) return t('tpl.export.uploadedV', { v: version })
  return file.templateSource ? t(`tpl.source.${file.templateSource}`) : t('tpl.source.legacy')
}
