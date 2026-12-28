// eksikAKeys.js — eksik ve eleştiri listesi düzeltmeleri, paket A. translations.js içine kayıtlıdır.
// Belge haritası, Belgeler sayfası ve "İlk adımlar" (U1–U5, U13, C31, C32). Var olan bir anahtarı
// burada tanımlamak metnini değiştirir (bu dosya translations.js'de sonradan kaydedilir).
export const EKSIK_A_STRINGS = {
  tr: {
    // U5: ilk ekranlarda "(text_id)" yok; örnek ipucu (proj.codePrefixHint) kalır.
    'proj.codePrefix': 'Kod öneki',
    'prefix.title': 'Kod öneki',
    // C32: her yerde "siz".
    'dmap.empty.cta': 'İlk dokümanınızı oluşturun',

    // U1: seçili blokta görünür "Aç" ve bir kerelik ipucu.
    'eksikA.dmap.open': 'Aç',
    'eksikA.dmap.openAria': '{title} dokümanını aç',
    'eksikA.dmap.openHint':
      'Dokümanı açmak için “Aç” düğmesine ya da Enter’a basın veya bloğa çift tıklayın.',
    'eksikA.dmap.hintClose': 'İpucunu kapat',
    // U3: "İki belgeyi birbirine bağlayın" adımı.
    'eksikA.dmap.linkHelp':
      'Bağlantı kurmak için bir bloğun kenarındaki noktalardan birini başka bir bloğa sürükleyin ya da bloğu seçip L tuşuna basın.',
    'eksikA.dmap.linkHelpFew': 'Bağlantı kurmak için önce en az iki doküman oluşturun.',
    // U13: bu oturumda kurulan bağı geri almanın denetim kaydındaki gerekçesi.
    'eksikA.dmap.undoReason': 'Geri alındı',
    'eksikA.dmap.linkHelpOwn':
      'Henüz size ait doküman yok. Önce bir doküman oluşturun, sonra kenarındaki noktayı başka bir dokümana sürükleyin.',
    // U5: Baseline ilk göründüğü yerde (Belgeler listesi, sürüm sütunu) bir kez açıklanır.
    'eksikA.spec.baselineTerm': 'Baseline, dokümanın dondurulmuş kopyasıdır.',
  },
  en: {
    'proj.codePrefix': 'Code prefix',
    'prefix.title': 'Code prefix',
    'dmap.empty.cta': 'Create your first document',

    'eksikA.dmap.open': 'Open',
    'eksikA.dmap.openAria': 'Open {title}',
    'eksikA.dmap.openHint':
      'To open the document, press “Open” or Enter, or double-click the block.',
    'eksikA.dmap.hintClose': 'Close tip',
    'eksikA.dmap.linkHelp':
      'To link documents, drag one of the dots on a block’s edge onto another block, or select a block and press L.',
    'eksikA.dmap.linkHelpFew': 'Create at least two documents first to link them.',
    'eksikA.dmap.undoReason': 'Undone',
    'eksikA.dmap.linkHelpOwn':
      'You do not own a document yet. Create one, then drag the dot on its edge to another document.',
    'eksikA.spec.baselineTerm': 'Baseline: a frozen copy of the document that does not change.',
  },
}
