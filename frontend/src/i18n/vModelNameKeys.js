// V modeli sadeleştirme (görev tanımı 26; sahip kararları 5, 6, 9): proje oluştururken belge adları,
// tek müşteri belgesi yönlendirmesi, Teknik İster Doğrulama Matrisi başlığı, belge tablosu Excel çıktısı.
export const V_MODEL_NAME_STRINGS = {
  tr: {
    'proj.docNames.title': 'Doküman adları',
    'proj.docNames.hint':
      'Dokümanların adını ve kısaltmasını kurumunuzun kullandığı biçimde yazın. Kısaltma doküman kodunun önekidir (örn. {ornek}). Sonradan doküman tipleri ayarından değiştirilebilir.',
    'proj.docNames.name': '{rol}: ad',
    'proj.docNames.shortCode': '{rol}: kısaltma',
    'proj.docNames.invalid':
      'Doküman adı boş olamaz. Kısaltma harf ya da rakamla başlamalı, en fazla 20 karakter olmalı, yalnız harf, rakam, nokta, tire ve alt çizgi içermeli ve iki dokümanda aynı olmamalıdır.',
    'proj.docNames.role.customer': 'Müşteri dokümanı',
    'proj.docNames.role.system': 'Sistem gereksinimleri',
    'proj.docNames.role.test-plan': 'Ana test planı',
    'proj.docNames.role.test-description': 'Test açıklaması',
    'proj.docNames.role.subsystem': 'Alt sistem gereksinimleri',
    'proj.docNames.role.software-high': 'Yazılım üst düzey gereksinimleri',
    'proj.docNames.role.software-low': 'Yazılım alt düzey gereksinimleri',
    'proj.docNames.role.generic': 'Diğer doküman',
    'chain.cmp.between': '{customer} ↔ {system}',
    'spec.export.xlsxTable': 'Excel (tablo)',
    'spec.export.xlsxDone': 'Doküman tablosu indirildi: {file}',
  },
  en: {
    'proj.docNames.title': 'Document names',
    'proj.docNames.hint':
      'Write the name and abbreviation of each document the way your organisation uses them. The abbreviation is the document code prefix (e.g. {ornek}). You can change them later in the document type settings.',
    'proj.docNames.name': '{rol}: name',
    'proj.docNames.shortCode': '{rol}: abbreviation',
    'proj.docNames.invalid':
      'A document name cannot be empty. An abbreviation must start with a letter or digit, be at most 20 characters, contain only letters, digits, dots, hyphens and underscores, and must not be used by two documents.',
    'proj.docNames.role.customer': 'Customer document',
    'proj.docNames.role.system': 'System requirements',
    'proj.docNames.role.test-plan': 'Master test plan',
    'proj.docNames.role.test-description': 'Test description',
    'proj.docNames.role.subsystem': 'Subsystem requirements',
    'proj.docNames.role.software-high': 'Software high-level requirements',
    'proj.docNames.role.software-low': 'Software low-level requirements',
    'proj.docNames.role.generic': 'Other document',
    'chain.cmp.between': '{customer} ↔ {system}',
    'spec.export.xlsxTable': 'Excel (table)',
    'spec.export.xlsxDone': 'Document table downloaded: {file}',
  },
}
