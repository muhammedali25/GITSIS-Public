// ============================================================================
//  approvalTraceKeys.js — 50 madde (31–37): onay son tarihi, devir, imza özeti, bağsız madde
//  raporu, kapsama eğilimi, bağ önerileri ve tek "doğrulanmış" tanımı.
//  translations.js sonunda STRINGS'e birleştirilir; TR/EN anahtar ve yer tutucu eşitliği sınanır.
// ============================================================================
export const APPROVAL_TRACE_STRINGS = {
  tr: {
    'at.common.cancel': 'Vazgeç',
    // 31 — son tarih
    'at.due.label': 'Son tarih: {date}',
    'at.due.late': 'Gecikti · {date}',
    'at.due.hint': 'Onayın son tarihi {date}.',
    'at.due.lateHint': 'Onayın son tarihi {date} idi; gecikti.',
    'at.due.field': 'Son tarih (isteğe bağlı)',
    // 32 — devir
    'at.del.open': 'Onayımı devret…',
    'at.del.openLead': 'Bir onayı devret…',
    'at.del.intro':
      'Bekleyen onay, bu dokümandaki tüm maddeleri onaylayabilen başka bir üyeye geçer. Verilmiş oylar silinmez; devralan karar verir.',
    'at.del.from': 'Devreden',
    'at.del.to': 'Devralacak kişi',
    'at.del.pick': 'Kişi seçin',
    'at.del.nobody': 'Uygun başka kişi yok',
    'at.del.reason': 'Gerekçe (zorunlu)',
    'at.del.submit': 'Devret',
    'at.del.history': 'Devirler',
    'at.del.mine': 'Onayınızı {to} kişisine devrettiniz',
    'at.del.arrow': 'devredildi →',
    'at.del.byLead': '{name} tarafından',
    // 33 — imza özeti
    'at.sign.print': 'Onay imza özeti (yazdır)',
    'at.sign.xlsx': 'XLSX olarak indir',
    'at.sign.popup': 'Yeni sekme açılamadı; özet dosya olarak indirildi.',
    // 34 — bağsız maddeler
    'at.orph.title': 'Bağlantısız maddeler',
    'at.orph.desc':
      'Haritada birbirine bağlı dokümanlarda, beklenen madde bağlantılarının hangilerinin eksik olduğunu gösterir. Haritada bağlantısı olmayan dokümanlar değerlendirilmez.',
    'at.orph.document': 'Doküman',
    'at.orph.allDocs': 'Tüm dokümanlar',
    'at.orph.kind': 'Eksik',
    'at.orph.allKinds': 'Tümü',
    'at.orph.cat.noUpstream': 'Üst bağlantısı yok',
    'at.orph.cat.noDownstream': 'Alt bağlantısı yok',
    'at.orph.cat.unverified': 'Doğrulayan maddesi yok',
    'at.orph.noLinks':
      'Doküman haritası’nda karşılama ya da doğrulama bağlantısı yok. Bu yüzden bağlantı da beklenmiyor.',
    'at.orph.none': 'Bağlantısız madde yok.',
    'at.orph.th.document': 'Doküman',
    'at.orph.th.item': 'Madde',
    'at.orph.th.title': 'Başlık',
    'at.orph.th.missing': 'Eksik',
    'at.orph.th.expected': 'Beklenen doküman',
    'at.orph.more': 'İlk satırlar gösteriliyor ({n} satırın tamamı XLSX dosyasında).',
    // 35 — kapsama eğilimi
    'at.cov.title': 'Kapsama eğilimi',
    'at.cov.upstream': 'Üst bağlantısı olan gereksinim %',
    'at.cov.verified': 'Doğrulanmış gereksinim %',
    'at.cov.since':
      'Kapsama geçmişi {date} tarihinden beri tutuluyor; önceki günler için veri yok.',
    'at.cov.notYet':
      'Kapsama geçmişi ilk günlük ölçümden sonra çizilir. Geçmiş günler doldurulmaz.',
    'at.cov.empty': 'Bu dönemde kapsama ölçülmüş gün yok.',
    // 37 — tek tanım
    'at.verified.definition':
      'Doğrulanmış gereksinim: doğrulama bağlantısı bulunan tüm test maddelerinin son sonucu "Geçti" ve hiçbir bağlantısı şüpheli değil (A / I / D / C yöntemlerinde doğrulama faaliyetleri de). Onay, doğrulama değildir.',
    // 36 — bağ önerileri
    'at.sug.title': 'Öneriler',
    'at.sug.pickRight': 'Önerileri görmek için sağdan bir doküman seçin.',
    'at.sug.loading': 'Benzer maddeler aranıyor…',
    'at.sug.filtered':
      'Mevcut öneriler sağdaki listede görünmüyor. Arama ve süzgeçleri kontrol edin.',
    'at.sug.none': 'Sağdaki listede bu maddeye benzer, bağlanmamış bir madde bulunamadı.',
    'at.sug.bind': 'Bağlantıyı incele',
    'at.sug.partial': 'Süre dolduğu için yalnızca incelenen maddeler gösteriliyor.',
    'at.sug.shared': 'Ortak ifadeler',
    'at.sug.similar': 'Başlık veya madde metni benziyor.',
    'at.sug.hide': 'Gizle',
    'at.sug.show': 'Göster',
    'at.sug.score': 'Benzerlik %{n}',
    'at.sug.help':
      'Yüzde, metinlerin benzerliğini gösterir. Bağlantı ancak siz onaylarsanız kurulur.',
    'at.sug.preview': '{code} için bağlantıyı incele',
    // Sunucu kodları
    'at.err.DUE_IN_PAST': 'Son tarih gelecekte olmalı.',
    'at.err.DELEGATE_FORBIDDEN':
      'Başkasının onayını yalnız doküman yöneticisi (doküman sahibi, Proje Yürütücüsü, Proje Teknik Yürütücüsü, Yönetici) devredebilir.',
    'at.err.DELEGATE_SAME_PERSON': 'Onay aynı kişiye devredilemez.',
    'at.err.DELEGATE_ALREADY_LISTED': 'Bu kişi zaten onaylayanlar arasında.',
    'at.err.NOT_AN_APPROVER': 'Bu kişi dokümanın onaylayanları arasında değil.',
    'at.err.NOTHING_TO_DELEGATE': 'Devredilecek bekleyen onay yok.',
    'at.err.DELEGATE_IS_AUTHOR':
      'Devralacak kişi açık maddelerden birinin yazarı, bu yüzden onaylayamaz.',
    'at.err.APPROVAL_NOT_SENT': 'Doküman onaya gönderilmemiş.',
    'at.err.SUGGEST_TOO_LARGE': 'Sağdaki kaynak öneri için çok büyük; daha dar bir doküman seçin.',
  },
  en: {
    'at.common.cancel': 'Cancel',
    'at.due.label': 'Due: {date}',
    'at.due.late': 'Overdue · {date}',
    'at.due.hint': 'Approval due date is {date}.',
    'at.due.lateHint': 'Approval was due on {date}; it is overdue.',
    'at.due.field': 'Due date (optional)',
    'at.del.open': 'Delegate my approval…',
    'at.del.openLead': 'Delegate an approval…',
    'at.del.intro':
      'The pending approval moves to another member who can approve every item in this document. Votes already given stay; the delegate decides.',
    'at.del.from': 'From',
    'at.del.to': 'Delegate to',
    'at.del.pick': 'Choose a person',
    'at.del.nobody': 'No other eligible person',
    'at.del.reason': 'Reason (required)',
    'at.del.submit': 'Delegate',
    'at.del.history': 'Delegations',
    'at.del.mine': 'You delegated your approval to {to}',
    'at.del.arrow': 'delegated →',
    'at.del.byLead': 'by {name}',
    'at.sign.print': 'Approval sign-off summary (print)',
    'at.sign.xlsx': 'Download as XLSX',
    'at.sign.popup': 'A new tab could not be opened; the summary was downloaded as a file.',
    'at.orph.title': 'Orphan items',
    'at.orph.desc':
      'Based on the document links in the document map: items expected to link to an item in the linked document but not linked. Documents without document links are not flagged.',
    'at.orph.document': 'Document',
    'at.orph.allDocs': 'All documents',
    'at.orph.kind': 'Missing',
    'at.orph.allKinds': 'All',
    'at.orph.cat.noUpstream': 'No parent link',
    'at.orph.cat.noDownstream': 'No child link',
    'at.orph.cat.unverified': 'No verifying item',
    'at.orph.noLinks':
      'The document map has no satisfies or verifies links, so no links are expected.',
    'at.orph.none': 'No orphan items.',
    'at.orph.th.document': 'Document',
    'at.orph.th.item': 'Item',
    'at.orph.th.title': 'Title',
    'at.orph.th.missing': 'Missing',
    'at.orph.th.expected': 'Expected document',
    'at.orph.more': 'Showing the first rows (all {n} rows are in the XLSX file).',
    'at.cov.title': 'Coverage trend',
    'at.cov.upstream': 'Requirements with upstream link %',
    'at.cov.verified': 'Verified requirements %',
    'at.cov.since': 'Coverage history is recorded since {date}; there is no data for earlier days.',
    'at.cov.notYet':
      'Coverage history is drawn after the first daily measurement. Past days are not filled in.',
    'at.cov.empty': 'No day in this period has coverage measured.',
    'at.verified.definition':
      'Verified requirement: every test item linked by a verifying link has a latest result of "Passed" and no link is suspect (for A / I / D / C methods, verification activities count too). Approval is not verification.',
    'at.sug.title': 'Suggestions',
    'at.sug.pickRight': 'Choose a document on the right for suggestions.',
    'at.sug.loading': 'Looking for similar items…',
    'at.sug.filtered': 'Suggested items are hidden. Check the search and filters on the right.',
    'at.sug.none': 'No similar unlinked items in the list on the right.',
    'at.sug.bind': 'Preview link',
    'at.sug.partial': 'Time limit reached. Only the items compared so far are shown.',
    'at.sug.shared': 'Shared terms',
    'at.sug.similar': 'Similar title or item text.',
    'at.sug.hide': 'Hide',
    'at.sug.show': 'Show',
    'at.sug.score': '{n}% similarity',
    'at.sug.help': 'Percentages show text similarity. Links are created only after you confirm.',
    'at.sug.preview': 'Preview link for {code}',
    'at.err.DUE_IN_PAST': 'The due date must be in the future.',
    'at.err.DELEGATE_FORBIDDEN':
      "Only a document manager (the document owner, the project manager, the project technical lead or the Administrator) can delegate someone else's approval.",
    'at.err.DELEGATE_SAME_PERSON': 'An approval cannot be delegated to the same person.',
    'at.err.DELEGATE_ALREADY_LISTED': 'This person is already an approver.',
    'at.err.NOT_AN_APPROVER': 'This person is not an approver of the document.',
    'at.err.NOTHING_TO_DELEGATE': 'There is no pending approval to delegate.',
    'at.err.DELEGATE_IS_AUTHOR':
      'The new approver wrote one of the open items and cannot approve it.',
    'at.err.APPROVAL_NOT_SENT': 'The document has not been sent for approval.',
    'at.err.SUGGEST_TOO_LARGE':
      'The right-hand source is too large for suggestions; choose a narrower document.',
  },
}

/** Bu bölümün sunucu kodları için çeviri anahtarı (yoksa null). */
export const atErrorKey = (code) =>
  code && Object.prototype.hasOwnProperty.call(APPROVAL_TRACE_STRINGS.tr, `at.err.${code}`)
    ? `at.err.${code}`
    : null
