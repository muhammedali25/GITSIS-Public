// ============================================================================
//  linkMatrixPageKeys.js — V6 S11 dizeleri (TR / EN): Çıktılar › Bağ matrisi sayfası (belge seçimi,
//  tek kapsam denetimi), Çıktılar sayfasındaki tek "Bağ matrisi" kartı ve değişim dosyası (ReqIF)
//  satırı, komut paleti eylemleri, içe alma sonucundan belgenin Tablosuna geçiş ve bağ tezgâhının
//  `?source=` ile açılışı. Hazır görünüm adları matrixKeys.js'tedir (`matrix.preset.*`).
// ============================================================================

export const LINK_MATRIX_PAGE_STRINGS = {
  tr: {
    'lmp.sub': 'Hangi madde hangi maddeye bağlı, tabloda görün ve Excel’e alın.',
    'lmp.preset.tidm.desc':
      'Seçilen dokümanların gereksinimleri, uyum durumu ve karşılayan maddeler.',
    'lmp.preset.gim.desc':
      'Müşteri maddesinden sistem ve alt sistem gereksinimine, teste uzanan zincir.',
    'lmp.preset.dm.desc': 'Her gereksinimin doğrulama yöntemi, testi ve sonucu.',
    'lmp.docs': 'Dokümanlar',
    'lmp.docs.all': 'Görünümün kendi kapsamı',
    'lmp.docs.some': '{count} doküman seçili',
    'lmp.docs.clear': 'Seçimi kaldır',
    'lmp.docs.hint':
      'Doküman seçmezseniz görünüm kendi kapsamını kullanır (örneğin tüm müşteri dokümanları).',
    'lmp.docs.empty': 'Bu projede henüz doküman yok.',
    'lmp.docs.loading': 'Dokümanlar yükleniyor…',
    'lmp.docs.pick': '{code} dokümanını kapsama al',
    'lmp.docs.descendants': 'Alt dokümanları de kat',
    'lmp.docs.withDescendants': '{count} doküman seçili, alt dokümanlarıyla',
    'lmp.docs.choose': 'Doküman seçin',

    'lmp.out.desc':
      'Teslim edilecek matrislerin hepsi aynı tablodan çıkar. Hazır görünümü seçin, isterseniz sütunları değiştirin, Excel ya da Word olarak indirin.',
    'lmp.out.presetsLabel': 'Hazır görünümle aç',
    'lmp.out.exchange': 'Değişim dosyası (ReqIF)',
    'lmp.out.exchangeDesc':
      'Gereksinimleri ve bağlantıları başka bir gereksinim aracına (örneğin DOORS) taşımak için.',
    'lmp.out.reqif': 'ReqIF (.reqif)',
    'lmp.out.reqifz': 'ReqIF paketi (.reqifz)',
    'lmp.out.reqifzHint': 'Resimler dosyanın içinde taşınır.',
    'lmp.out.reqifDone': '{file} indirildi.',
    'lmp.out.reqifFailed': 'ReqIF dosyası indirilemedi.',

    'lmp.palette.preset': 'Bağlantı tablosu: {name}',
    'lmp.ing.table': 'Tabloda göster',
    'lmp.dash.noTest': 'Testi olmayanları tabloda göster',
    'lmp.lw.prefilled': '{code} kaynak olarak seçildi. Sağdan bağlanacak maddeyi seçin.',
    'lmp.lw.sourceMissing': 'İstenen madde bulunamadı ya da görme yetkiniz yok.',
  },
  en: {
    'lmp.sub': 'See which item links to which in a table and export it.',
    'lmp.preset.tidm.desc':
      'Requirements in the selected documents, their compliance status and satisfying items.',
    'lmp.preset.gim.desc':
      'The chain from a customer clause to system and subsystem requirements and tests.',
    'lmp.preset.dm.desc': 'The verification method, test and result of every requirement.',
    'lmp.docs': 'Documents',
    'lmp.docs.all': 'The view’s own scope',
    'lmp.docs.some': '{count} documents selected',
    'lmp.docs.clear': 'Clear selection',
    'lmp.docs.hint':
      'Without a document selection the view uses its own scope (for example all customer documents).',
    'lmp.docs.empty': 'This project has no documents yet.',
    'lmp.docs.loading': 'Loading documents…',
    'lmp.docs.pick': 'Include document {code}',
    'lmp.docs.descendants': 'Include child documents',
    'lmp.docs.withDescendants': '{count} documents selected, with child documents',
    'lmp.docs.choose': 'Choose a document',

    'lmp.out.desc':
      'All deliverable matrices come from the same table. Pick a ready view, change the columns if you like, download as Excel or Word.',
    'lmp.out.presetsLabel': 'Open with a ready view',
    'lmp.out.exchange': 'Exchange file (ReqIF)',
    'lmp.out.exchangeDesc':
      'To move requirements and links to another requirements tool (for example DOORS).',
    'lmp.out.reqif': 'ReqIF (.reqif)',
    'lmp.out.reqifz': 'ReqIF package (.reqifz)',
    'lmp.out.reqifzHint': 'Images travel inside the file.',
    'lmp.out.reqifDone': '{file} downloaded.',
    'lmp.out.reqifFailed': 'The ReqIF file could not be downloaded.',

    'lmp.palette.preset': 'Link table: {name}',
    'lmp.ing.table': 'Show as table',
    'lmp.dash.noTest': 'Show untested items in the table',
    'lmp.lw.prefilled': '{code} is selected as the source. Pick the item to link on the right.',
    'lmp.lw.sourceMissing': 'The requested item was not found or you cannot see it.',
  },
}
