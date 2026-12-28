export const systemInfoFields = [
  ['generalDescription', 'Genel açıklama', 'General description', 4000],
  ['name', 'Sistem adı', 'System name', 200],
  ['code', 'Sistem kodu', 'System identifier', 100],
  ['abbreviation', 'Kısaltma', 'Abbreviation', 80],
  ['version', 'Sistem sürümü', 'System version', 80],
  ['purpose', 'Sistemin amacı ve işlevi', 'System purpose and function', 2000],
  ['environment', 'Çalışma ortamı ve yerleri', 'Operating environment and sites', 1000],
  ['users', 'Kullanıcılar', 'Users', 1000],
  ['organizations', 'Geliştirme ve bakım ekipleri', 'Development and maintenance teams', 1000],
  ['history', 'Sistem geçmişi', 'System history', 1000],
  ['distribution', 'Dağıtım ve kullanım koşulları', 'Distribution and use restrictions', 1000],
]

export function systemInfoError(error, en) {
  if (error?.code === 'COMMON_SECTION_PROTECTED')
    return en
      ? 'This section cannot be linked safely. Reload and check the pending edits.'
      : 'Bu bölüm güvenle bağlanamıyor. Bilgileri yeniden yükleyip bekleyen düzenlemeleri kontrol edin.'
  if (error?.code === 'COMPONENT_NOT_FOUND')
    return en ? 'The selected component is unavailable.' : 'Seçili bileşene erişilemiyor.'
  if (error?.code === 'SYSTEM_INFO_STALE')
    return en
      ? 'The source has changed. Reload before trying again.'
      : 'Kaynak değişti. Yeniden denemeden önce bilgileri tekrar yükleyin.'
  if (error?.code === 'SYSTEM_INFO_INVALID')
    return en
      ? 'Review field lengths and remove invalid characters.'
      : 'Alan uzunluklarını kontrol edin ve geçersiz karakterleri kaldırın.'
  if (error?.code === 'SYSTEM_INFO_LIMIT')
    return en
      ? 'The project has reached the system information size limit.'
      : 'Projenin sistem bilgileri boyut sınırına ulaştınız.'
  if (error?.status === 403)
    return en ? 'You do not have access to this action.' : 'Bu işlem için yetkiniz yok.'
  if (error?.code === 'CHANGE_REQUEST_REQUIRED')
    return en ? 'A change request is required.' : 'Değişiklik talebi gerekiyor.'
  if (error?.status === 423)
    return en
      ? 'A section is being edited. Try again later.'
      : 'Bir bölüm düzenleniyor. Daha sonra tekrar deneyin.'
  return en ? 'The operation could not be completed.' : 'İşlem tamamlanamadı.'
}

export const sourceLabels = {
  tr: {
    library: 'Proje ve ürün metin kütüphanesi',
    hint: 'Genel açıklama, uygun belgelerin 1.2 bölümünde kullanılır. Bileşen açıklaması boşsa proje metni geçerlidir.',
    component: 'Ürün',
    project: 'Proje',
    saved: 'Kayıtlı açıklama',
    applied: 'Belgedeki kaynak',
    fromProduct: 'Ürün ağacındaki açıklamayı kullan',
    fromProject: 'Proje açıklamasını kullan',
    inherit: 'Proje metnine dön',
    inherited: 'Proje metni kullanılıyor',
    auto: 'Otomatik',
    manual: 'Belgeye özel',
    version: 'Kaynak sürümü',
    original: 'Alınan sürüm',
    override: 'Belgeye özel tut',
    pull: 'Kaynaktan çek',
    restore: 'Kaynağa dön',
    confirm: 'Belgeye özel metin güncel kaynak metniyle değiştirilecek. Diğer bölümler korunacak.',
    cancel: 'Vazgeç',
    detached: 'Metin artık belgeye özel. Belge içinde düzenleyebilirsiniz.',
  },
  en: {
    library: 'Project and product text library',
    hint: 'Matching documents use the general description in section 1.2. Leave it blank on a component to inherit the project text.',
    component: 'Product',
    project: 'Project',
    saved: 'Saved description',
    applied: 'Source in document',
    fromProduct: 'Use the product tree description',
    fromProject: 'Use the project description',
    inherit: 'Use project text again',
    inherited: 'Using project text',
    auto: 'Automatic',
    manual: 'Document override',
    version: 'Source version',
    original: 'Applied version',
    override: 'Keep a document override',
    pull: 'Pull from source',
    restore: 'Revert to source',
    confirm:
      'The current source text will replace this document override. Other sections will stay unchanged.',
    cancel: 'Cancel',
    detached: 'This text is now specific to the document. You can edit it in the document.',
  },
}
