/**
 * Word ve Excel'den gelen resim anlamsız bir adla saklanır. Görünen ve indirilen adı, sunucunun
 * verdiği kaynak addan (`derivedFrom`) ve sıradan (`derivedIndex`) kurulur. Kayıtlı ad değişmez,
 * `storedName` alanında kalır. Öteki dosyalar olduğu gibi döner.
 */
export function libraryFile(doc, t) {
  if (!doc.derivedIndex) return doc
  const source = doc.derivedFrom?.replace(/\.[^.]+$/, '')
  const name = source
    ? t('docs.derived.name', { name: source, n: doc.derivedIndex })
    : t('docs.derived.unnamed', { n: doc.derivedIndex })
  return { ...doc, fileName: name + doc.ext, storedName: doc.fileName }
}
