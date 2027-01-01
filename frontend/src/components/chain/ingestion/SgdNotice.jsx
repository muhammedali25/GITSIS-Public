import { useLang } from '../../../context/LanguageContext.jsx'

export default function SgdNotice({ source, manual = false }) {
  const { lang } = useLang()
  if (!source) return null
  const en = lang === 'en'
  const stats = [
    [en ? 'Requirements' : 'Gereksinim', source.requirements],
    [en ? 'Headings' : 'Başlık', source.headings],
    [en ? 'With verification method' : 'Doğrulama yöntemi bulunan', source.withMethods],
  ]
  const review = [
    [en ? 'Requirements without ID' : 'Kimliği boş gereksinim', source.missingIds],
    [
      en ? 'Unclassified rows kept as text' : 'Metin olarak korunan niteliksiz satır',
      source.missingNature,
    ],
    [en ? 'Repeated IDs' : 'Tekrarlanan kimlik', source.duplicateIds],
    [en ? 'IDs without a unique match' : 'Eşleştirilemeyen kimlik', source.unmatched],
    [en ? 'Numbers without text' : 'Metni boş numara', source.emptyLabels],
  ].filter(([, count]) => count > 0)
  const list = (items) =>
    items.map(([name, count]) => count + ' ' + name.toLocaleLowerCase(en ? 'en' : 'tr')).join(' · ')
  return (
    <div
      className="space-y-1 rounded-lg border border-ui-line bg-ui-surface px-3 py-2 text-[13px]"
      data-testid="sgd-summary"
    >
      <strong>{en ? 'System requirements detected' : 'Sistem Gereksinim Dokümanı tanındı'}</strong>
      {manual ? (
        <p className="text-ui-warn">
          {en
            ? 'Manual rules override automatic SGD recognition.'
            : 'Elle seçtiğiniz kurallar otomatik SGD eşlemesinin yerini alacak.'}
        </p>
      ) : (
        <>
          <p>{list(stats)}</p>
          <p className="text-ui-text-2">
            {en
              ? 'New requirements use their source IDs. Existing IDs are preserved on revision. Each traceability table stays together.'
              : 'Yeni gereksinimlerde kaynak kimlikleri kullanılır. Revizyonda mevcut kimlikler korunur. Her izlenebilirlik tablosu tek parça kalır.'}
          </p>
          {review.length > 0 && <p className="text-ui-warn">{list(review)}</p>}
          {!!source.unmatchedExamples?.length && (
            <details className="text-ui-text-2">
              <summary className="cursor-pointer font-medium">
                {en ? 'Unmatched references' : 'Eşleşmeyen başvurular'}
              </summary>
              <ul className="space-y-1 py-1">
                {source.unmatchedExamples.map(({ id, table, row, kind, reason }) => (
                  <li key={id} className="break-words">
                    <strong>{id}</strong>
                    {en ? ` · Table ${table}, row ${row} · ` : ` · Tablo ${table}, satır ${row} · `}
                    {kind === 'heading'
                      ? en
                        ? 'Heading'
                        : 'Başlık'
                      : kind === 'requirement'
                        ? en
                          ? 'Requirement'
                          : 'Gereksinim'
                        : en
                          ? 'Reference'
                          : 'Başvuru'}
                    {' — '}
                    {reason === 'duplicate'
                      ? en
                        ? 'Multiple entries have this ID.'
                        : 'Bu kimlik birden çok kayıtta var.'
                      : en
                        ? 'No entry has this ID in the main text.'
                        : 'Ana içerikte bu kimlikle bir kayıt yok.'}
                  </li>
                ))}
              </ul>
              <p>
                {source.unmatched > source.unmatchedExamples.length &&
                  (en ? 'Some examples are shown. ' : 'Örneklerin bir kısmı gösteriliyor. ')}
                {en
                  ? 'Source rows are kept without automatic links.'
                  : 'Kaynak satırları korunur. Otomatik bağlantı kurulmaz.'}
              </p>
            </details>
          )}
        </>
      )}
    </div>
  )
}
