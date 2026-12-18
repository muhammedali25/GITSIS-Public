import { useLang } from '../../context/LanguageContext.jsx'

const labels = {
  CHANGE_NOTE_REQUIRED: [
    'Bu proje değişiklik notu gerektiriyor. Kaydı düzenleme ekranından güncelleyin.',
    'A change note is required. Update this item in its editor.',
  ],
  CHANGE_REQUEST_REQUIRED: [
    'Bu kayıt için değişiklik talebi gerekli.',
    'A change request is required for this item.',
  ],
  WORKFLOW_LOCKED: [
    'İş akışı bu durumda düzenlemeye izin vermiyor.',
    'The current workflow state prevents editing.',
  ],
  WORKFLOW_STATE_ROLE: [
    'Rolünüz bu durumda düzenlemeye izin vermiyor.',
    'Your role cannot edit this workflow state.',
  ],
  WORKFLOW_REQUIRED_FIELDS: [
    'İş akışının zorunlu alanlarını denetleyin.',
    'Check the required workflow fields.',
  ],
  APPROVAL_LOCKED: ['Onaylı kayıt kilitli.', 'The approved item is locked.'],
  REQIF_ARCHIVE_INVALID: [
    'Arşiv veya dosya türü geçersiz. Tek bir ReqIF dosyası içeren bir paket seçin.',
    'Check the file type and use an archive with one ReqIF document.',
  ],
  REQIF_IDENTITY_CONFLICT: [
    'Kimlikler çakışıyor. Modülü ve nesne numaralarını denetleyin.',
    'Conflicting identities. Check the module and object numbers.',
  ],
  REQIF_XML_DECLARATION: [
    'ReqIF dosyasını DOCTYPE ve ENTITY bildirimleri olmadan yeniden üretin.',
    'Generate the ReqIF file again without DOCTYPE or ENTITY declarations.',
  ],
  REQIF_PARSE_FAILED: [
    'XML okunamadı. UTF-8 kodlamasını ve dosya yapısını denetleyin.',
    'Cannot read XML. Check the UTF-8 encoding and document structure.',
  ],
  REQIF_MEDIA_INVALID: [
    'Görsel bulunamadı veya biçimi geçersiz. Arşivdeki PNG/JPEG yollarını denetleyin.',
    'Missing or invalid image. Check the PNG/JPEG paths in the archive.',
  ],
  REQIF_DOCUMENT_LOCKED: [
    'Doküman düzenlemeye kapalı. Onay durumunu kontrol edin.',
    'The document cannot be edited. Check its approval status.',
  ],
  REIMPORT_CHANGED: [
    'Dosya veya eşleşmeler değişti. Önizlemeyi yenileyin.',
    'The file or matches changed. Refresh the preview.',
  ],
  INVALID_CLEARANCE: [
    'Kaynağın gizlilik sınıfını kontrol edin.',
    'Check the source classification.',
  ],
  DOORS_UNKNOWN_ATTRIBUTE: [
    'Özel alan hedefte tanımlı değil. Profili düzenleyin.',
    'The target attribute is undefined. Edit the profile.',
  ],
  DOORS_FIELD_CONFLICT: [
    'Aynı alana farklı değerler eşlendi. Profili denetleyin.',
    'Different values map to one field. Check the profile.',
  ],
  DOORS_FIELD_LIMIT: [
    'Alan uzunluk sınırını aşıyor. Kaynak değeri denetleyin.',
    'Field too long. Check the source value.',
  ],
  DOORS_NO_IDENTITY: [
    'Kalıcı kimlik eksik. Absolute Number sütununu denetleyin.',
    'Missing identity. Check the Absolute Number column.',
  ],
  INVALID_METHOD: ['Doğrulama yöntemi tanınmadı.', 'Unrecognised verification method.'],
  INVALID_RELATION: ['Ucu eksik bağ atlandı.', 'Skipped a link with a missing endpoint.'],
  UNKNOWN_DEFINITION: ['Öznitelik tanımı bulunamadı.', 'Missing attribute definition.'],
  UNRESOLVED_ENUM: [
    'Seçenek adı çözülemedi. Ham kimlik kullanıldı.',
    'Unknown choice. The raw ID was used.',
  ],
  MISSING_VALUE: ['Öznitelik değeri okunamadı.', 'Unreadable attribute value.'],
  MISSING_IDENTIFIER: ['Kimliği olmayan nesne atlandı.', 'Skipped an object without an ID.'],
  OLE_REMOVED: ['Gömülü OLE nesnesi aktarılmadı.', 'Embedded OLE object omitted.'],
  DUPLICATE_IDENTIFIER: ['Yinelenen nesne kimliği.', 'Duplicate object ID.'],
  EMPTY_OBJECT: ['Boş nesne.', 'Empty object.'],
  DANGLING_RELATION: ['Bağ ucu dosyada yok.', 'Link endpoint absent from the file.'],
}

export function reqifMessage(code, lang) {
  return Object.hasOwn(labels, code) ? labels[code][lang === 'en' ? 1 : 0] : null
}

export default function ReqifSummary({ data, preview = false }) {
  const { lang } = useLang()
  const text = (tr, en) => (lang === 'en' ? en : tr)
  const rows = [
    ['objects', 'Nesne', 'Objects'],
    ['modules', 'Modül', 'Modules'],
    ['newItems', 'Yeni aday', 'New candidates'],
    ['matches', 'Eşleşen', 'Matches'],
    ['deleted', 'Kaynakta silinmiş', 'Deleted at source'],
    ['skipped', 'Atlanan', 'Skipped'],
    ['relations', 'Dosyadaki bağ', 'Source links'],
    ['embedded', 'XHTML görseli', 'XHTML images'],
    ['attached', 'Kitaplık görseli', 'Library images'],
    ['unused', 'Kullanılmayan ek', 'Unused attachments'],
    ['warningCount', 'Uyarı', 'Warnings'],
    ['skippedLockedLinks', 'Kilitli bağ', 'Locked links'],
    ['skippedEmpty', 'Boş nesne', 'Empty objects'],
    ['rejected', 'Reddedilen', 'Rejected'],
  ].filter(([key]) => typeof data[key] === 'number' && (preview || data[key] > 0))
  if (!rows.length && !data.parserWarnings?.length) return null
  return (
    <section
      className="my-3 space-y-2 rounded-md border border-ui-line bg-ui-surface p-3 text-left text-[13px] text-ui-text [overflow-wrap:anywhere]"
      data-testid="reqif-summary"
    >
      {preview && (
        <>
          <h2 className="font-semibold">
            {text('Önizleme • Kayıt yapılmadı', 'Preview • No records saved')}
          </h2>
          <p className="text-ui-text-2">
            {text(
              'Bu aktarım doküman ağacı oluşturmaz. Bağlar ve numaralar uygulamada doğrulanır. Modül ve alan seçimi için DOORS profilini kullanın.',
              'This import does not create a document tree. Links and numbering are validated on apply. Use a DOORS profile to select modules and map fields.',
            )}
          </p>
        </>
      )}
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {rows.map(([key, tr, en]) => (
          <div key={key}>
            <dt className="text-ui-text-2">{text(tr, en)}</dt>
            <dd className="font-semibold tabular-nums">{data[key]}</dd>
          </div>
        ))}
      </dl>
      {!!data.examples?.length && (
        <details>
          <summary className="cursor-pointer">{text('İlk adaylar', 'First candidates')}</summary>
          <ol>
            {data.examples.map((row) => (
              <li key={row.identifier}>
                <bdi>{row.identifier}</bdi> ·{' '}
                {row.matched ? text('Eşleşen', 'Matched') : text('Yeni', 'New')} · {row.title}
              </li>
            ))}
          </ol>
        </details>
      )}
      {!!data.parserWarnings?.length && (
        <details className="text-ui-warn">
          <summary className="cursor-pointer">
            {text('İlk uyarıları incele', 'Review first warnings')}
          </summary>
          <ul>
            {data.parserWarnings.slice(0, 100).map((w, i) => (
              <li key={i}>
                <bdi>{w.identifier}</bdi> {reqifMessage(w.code, lang) || w.message}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
