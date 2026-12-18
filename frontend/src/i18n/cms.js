const messages = {
  label: ['Doküman numarası', 'Document number'],
  check: ['Numarayı kontrol et', 'Check number'],
  reloadSettings: ['Bağlantı ayarlarını yeniden oku', 'Reload connection settings'],
  numberPreview: [
    'CMS bağlantısı hazır olana kadar numara sorgusu ve tahsis talebi gönderilemez.',
    'Number checks and allocation requests require a configured CMS connection.',
  ],
  bom: ['CMS ürün ağacı', 'CMS product tree'],
  projectPick: ['Proje', 'Project'],
  configuration: ['Konfigürasyon', 'Configuration'],
  revision: ['Revizyon', 'Revision'],
  branch: ['Başlangıç dalı', 'Starting branch'],
  levels: ['Seviye sayısı', 'Number of levels'],
  preview: ['Farkları ön izle', 'Preview differences'],
  import: ['CMS’den aktar', 'Import from CMS'],
  bomHint: [
    'CMS aktarımı henüz kapalı. Seçtiğiniz dalı istediğiniz seviyeye kadar alıp değişiklikleri aktarmadan önce inceleyebileceksiniz.',
    'CMS import is not available yet. You will be able to choose a branch and depth, then review differences before importing.',
  ],
  local: [
    'CMS kapalı. Numara yalnız GİTSİS’e kaydedilir.',
    'CMS is off. The number will only be saved in GİTSİS.',
  ],
  fixed: [
    'CMS tarafından tahsis edildi. Bu numara değiştirilemez.',
    'Allocated by CMS. This number is fixed.',
  ],
  original: [
    'Mevcut numara korunur. Yeni numara için CMS tahsisi gerekir.',
    'The existing number is retained. Changing it requires a CMS allocation.',
  ],
  loading: ['CMS ayarları alınıyor…', 'Loading CMS settings…'],
  format: [
    'EH, dört karakterli proje kodu ve üç karakterli doküman kodu girin.',
    'Use EH, a four-character project code and a three-character document code.',
  ],
  config: [
    'CMS bağlantısı hazır değil. Sistem yöneticisine başvurun.',
    'CMS is not configured. Contact the administrator.',
  ],
  project: [
    'Projenin dört karakterli CMS kodu tanımlanmalı.',
    'The project needs a four-character CMS code.',
  ],
  clearance: [
    'Bu gizlilik derecesinde CMS’ye numara gönderilemez.',
    'CMS does not accept this classification level.',
  ],
  checking: ['CMS’de kontrol ediliyor…', 'Checking CMS…'],
  available: [
    'Numara uygun. Dokümanı oluşturmadan önce CMS’den tahsis isteyin.',
    'Available. Request allocation from CMS before saving.',
  ],
  taken: [
    'Bu numara kullanımda. Bir öneri seçin veya başka bir numara girin.',
    'This number is in use. Choose a suggestion or enter another number.',
  ],
  sending: ['Talep CMS’ye iletiliyor…', 'Sending the request to CMS…'],
  requesting: [
    'Talebin alındığı doğrulanamadı. Aynı taleple tekrar deneyin.',
    'No confirmation received. Retry the same request.',
  ],
  pending: [
    'Talep CMS’de bekliyor. Tahsisten sonra bu numarayı kullanabilirsiniz.',
    'Awaiting CMS allocation. You can use this number once allocated.',
  ],
  allocated: ['CMS tahsisi doğrulandı.', 'CMS allocation confirmed.'],
  rejected: [
    'CMS bu talebi kabul etmedi. Yeni bir numara seçin.',
    'CMS declined the request. Select another number.',
  ],
  error: [
    'CMS yanıtı doğrulanamadı. Bağlantıyı kontrol edip tekrar deneyin.',
    'CMS response could not be verified. Check the connection and try again.',
  ],
  recheck: ['CMS’de tekrar kontrol et', 'Check CMS again'],
  request: ['CMS’den numara talep et', 'Request number from CMS'],
  retry: ['Aynı talebi tekrar gönder', 'Retry same request'],
  suggest: ['Alternatif numara öner', 'Suggest an alternative'],
  suggestions: ['CMS önerileri', 'CMS suggestions'],
  none: [
    'CMS başka numara önermedi. Doküman kodunu değiştirerek tekrar deneyin.',
    'No alternatives from CMS. Try a different document code.',
  ],
  mine: ['Kullanılmamış CMS taleplerim', 'My unused CMS requests'],
  receipt: ['Talep kimliği', 'Request ID'],
  issued: ['Tahsis kaydı', 'Allocation ID'],
  restore: ['Mevcut numarayı koru', 'Keep current number'],
  stale: [
    'Numara doğrulanamadı. CMS durumunu yenileyin.',
    'Number not verified. Refresh the CMS status.',
  ],
}

const language = (index) =>
  Object.fromEntries(Object.entries(messages).map(([key, pair]) => [`cms.${key}`, pair[index]]))

export const CMS_STRINGS = { tr: language(0), en: language(1) }
