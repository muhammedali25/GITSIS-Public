export const workbookRoles = {
  sourceId: ['Gereksinim kimliği (kaynak ID)', 'Requirement ID (source ID)'],
  title: ['Gereksinim başlığı', 'Requirement title'],
  parentHeading: ['Üst başlık', 'Parent heading'],
  parentHeadingId: ['Üst başlık kimliği', 'Parent heading ID'],
  childHeading: ['Alt başlık', 'Subheading'],
  childHeadingId: ['Alt başlık kimliği', 'Subheading ID'],
}

export function WorkbookColumnHint({ roles, externalKey, lang }) {
  const values = Object.values(roles)
  const source = values.includes('sourceId')
  const external = values.includes('attr:' + externalKey)
  const en = lang === 'en'
  return (
    <p className="mt-2 text-[12px] text-ui-text-2" role="status">
      {source
        ? en
          ? 'New requirements use the source ID. Blank IDs are generated. Invalid or duplicate IDs stop the import.'
          : 'Yeni gereksinimlerde kaynak ID kullanılır. Boşsa kimlik üretilir. Geçersiz veya yinelenen kimlik aktarımı durdurur.'
        : en
          ? 'New requirements get generated IDs.'
          : 'Yeni gereksinimler için kimlik üretilir.'}{' '}
      {external
        ? en
          ? 'The external number is kept as an attribute.'
          : 'Harici No öznitelik olarak korunur.'
        : en
          ? 'Choose External number to keep a value as an attribute.'
          : 'Değeri öznitelik olarak saklamak için Harici No seçin.'}{' '}
      {en
        ? 'Matched requirements keep their existing IDs.'
        : 'Eşleşen gereksinimlerin kimliği değişmez.'}
    </p>
  )
}
