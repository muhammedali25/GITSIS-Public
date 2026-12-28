// eksikCKeys.js — eksik ve eleştiri listesi düzeltmeleri, paket C. translations.js içine kayıtlıdır.
//  ec.gap.*    eksik bağ adları (sözlükle aynı: "Üst bağı yok" / "Alt bağı yok" / "Testi yok")
//  ec.lw.*     bağ tezgâhı: boşluk süzgeci, "Eksik: … · Matrise dön" şeridi
//  ec.orph.*   Bağsız maddeler raporu: maddeyi aç, "Bağ kur", "Daha fazla göster"
//  ec.trace.*  kayıt paneli "Bağlar" bölüm başlıkları ve tıklanabilir rozetler
//  ec.link.*   "Bağ ekle" formu: kuruldu bildirimi + "Geri al", klavye ipucu
//  ec.sx.*     Şüpheli bağlar: nedenin satır içi farkı
export const EKSIK_C_STRINGS = {
  tr: {
    'ec.gap.noParent': 'Üst bağlantısı yok',
    'ec.gap.noChild': 'Alt bağlantısı yok',
    'ec.gap.noTest': 'Testi yok',

    'ec.lw.gap': 'Eksik: {gap}',
    'ec.lw.backMatrix': 'Tabloya dön',
    'ec.lw.backReport': 'Rapora dön',
    'ec.lw.gapFilter': '{pane}: eksik bağlantı süzgeci',
    'ec.lw.gapAll': 'Tüm maddeler',
    // Var olan anahtarın metni değişir (U15: eski "Yalnız bağsız").
    'lw.pane.unlinked': 'Hiç bağlantısı olmayanlar',
    'ec.lw.gap.noParent': 'Üst bağlantısı yok',
    'ec.lw.gap.noTest': 'Testi yok',

    'ec.orph.th.action': 'Eylem',
    'ec.orph.open': '{code} maddesini aç',
    'ec.orph.link': 'Bağlantı kur',
    'ec.orph.linkHint': '{code} için bağlantı kur',
    'ec.orph.shown': '{n} / {total} satır gösteriliyor.',
    'ec.orph.more': 'Daha fazla göster',

    'ec.trace.upReq': 'Karşıladığı üst gereksinimler',
    'ec.trace.upTest': 'Doğruladığı gereksinimler',
    'ec.trace.upTerm': 'Atandığı gereksinimler',
    'ec.trace.down': 'Onu karşılayan alt gereksinimler',
    'ec.trace.tests': 'Doğrulayan testler',
    'ec.trace.suspectReview': '{code} ile şüpheli bağlantıyı gözden geçirin',
    'ec.trace.addParent': 'Üst bağlantısı yok: üst bağlantı ekleyin',
    'ec.trace.addTest': 'Testi yok: test bağlantısı ekleyin',

    'ec.link.created': 'Bağlantı kuruldu: {from} → {to}',
    'ec.link.undo': 'Geri al',
    'ec.link.undoAria': '{from} → {to} bağlantısını geri alın',
    'ec.link.undone': 'Bağlantı geri alındı.',
    'ec.link.undoReason': 'Geri alındı',
    'ec.link.keys': 'Enter ilk eşleşmeyi seçer, Ctrl+Enter bağlar.',

    'ec.sx.diffShow': 'Neyin değiştiğini göster',
    'ec.sx.diffHide': 'Değişikliği gizle',
    'ec.sx.diffError': 'Değişiklik yüklenemedi.',
  },
  en: {
    'ec.gap.noParent': 'No parent link',
    'ec.gap.noChild': 'No child link',
    'ec.gap.noTest': 'No test',

    'ec.lw.gap': 'Missing: {gap}',
    'ec.lw.backMatrix': 'Back to the table',
    'ec.lw.backReport': 'Back to the report',
    'ec.lw.gapFilter': '{pane}: missing link filter',
    'ec.lw.gapAll': 'All items',
    'lw.pane.unlinked': 'Items with no links',
    'ec.lw.gap.noParent': 'No parent link',
    'ec.lw.gap.noTest': 'No test',

    'ec.orph.th.action': 'Action',
    'ec.orph.open': 'Open item {code}',
    'ec.orph.link': 'Create link',
    'ec.orph.linkHint': 'Create a link for {code}',
    'ec.orph.shown': 'Showing {n} of {total} rows.',
    'ec.orph.more': 'Show more',

    'ec.trace.upReq': 'Parent requirements it satisfies',
    'ec.trace.upTest': 'Requirements it verifies',
    'ec.trace.upTerm': 'Requirements it is assigned to',
    'ec.trace.down': 'Child requirements that satisfy it',
    'ec.trace.tests': 'Verifying tests',
    'ec.trace.suspectReview': 'Review the suspect link with {code}',
    'ec.trace.addParent': 'No parent link: add a parent link',
    'ec.trace.addTest': 'No test: add a test link',

    'ec.link.created': 'Link created: {from} → {to}',
    'ec.link.undo': 'Undo',
    'ec.link.undoAria': 'Undo the link {from} → {to}',
    'ec.link.undone': 'Link undone.',
    'ec.link.undoReason': 'Undone',
    'ec.link.keys': 'Enter picks the first match, Ctrl+Enter links.',

    'ec.sx.diffShow': 'Show what changed',
    'ec.sx.diffHide': 'Hide the change',
    'ec.sx.diffError': 'The change could not be loaded.',
  },
}
