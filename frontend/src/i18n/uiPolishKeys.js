// ============================================================================
//  uiPolishKeys.js — Arayüz cilası: proje kartının tek "Diğer işlemler" menüsü ve "İlk adımlar"
//  ince satırı. translations.js sonunda STRINGS'e birleştirilir; TR/EN eşitliği sınanır.
// ============================================================================
export const UI_POLISH_STRINGS = {
  tr: {
    'proj.card.moreFor': '"{name}" için diğer işlemler',
    'proj.card.members': 'Üyeler',
    'proj.card.copy': 'Kopyala',
    'gs.next': 'Sıradaki: {step}',
    'gs.expand': 'Tüm adımları göster',
    'gs.collapse': 'Adım listesini kapat',
    'dmap.menu.orphans': 'Bağlantısız maddeler',
    'session.locked.copy': 'Kaydedilmemiş metni kopyala',
    'session.locked.copied': 'Kaydedilmemiş metin panoya kopyalandı.',
    'session.locked.copyNone': 'Sayfada kopyalanacak metin bulunamadı.',
    'session.locked.copyFailed': 'Metin panoya kopyalanamadı. Tarayıcının pano iznini denetleyin.',
    'session.locked.mustChange.title': 'Parolanızı değiştirmeniz gerekiyor',
    'session.locked.mustChange.body':
      'Giriş doğrulandı, ancak devam etmeden önce parolanızı değiştirmelisiniz. Parola ekranına geçince bu sayfa kapanır ve kaydedilmemiş metin kaybolur: önce metni kopyalayın.',
    'session.locked.mustChange.go': 'Parola değiştirme ekranına geç',
    'help.card.mapWork.title': 'Haritada çalışma',
    'help.card.mapWork.body':
      'Birden çok doküman seçmek için Shift veya Ctrl ile tıklayın, boş alanda sol tuşla sürükleyin ya da Ctrl+A’ya basın. Seçimi sürükleyerek veya ok tuşlarıyla taşıyın. Dokümanın işlemleri sağ tık menüsündedir. Boş alana sağ tıklayıp “Not ekle” veya “Çerçeve çiz”i seçin. Haritayı “…” menüsünden SVG veya PNG olarak indirin. Geri alma, yineleme ve “Haritada bul” araç çubuğundadır.',
    'help.card.account.title': 'Hesap ve görünüm',
    'help.card.account.body':
      'Sağ üstteki kullanıcı menüsünden “Hesabım”ı açın. “Parola” bölümünde parolanızı değiştirir, “Dil ve erişilebilirlik” bölümünde yazı boyutunu ve yoğunluğu seçersiniz. Bu seçimler bu tarayıcıda saklanır. Dil üst çubuktaki TR / EN düğmesiyle, açık / koyu tema güneş / ay düğmesiyle değişir. Dar ekranda ikisi de kullanıcı menüsündedir.',
  },
  en: {
    'proj.card.moreFor': 'More actions for "{name}"',
    'proj.card.members': 'Members',
    'proj.card.copy': 'Copy',
    'gs.next': 'Next: {step}',
    'gs.expand': 'Show all steps',
    'gs.collapse': 'Close the step list',
    'dmap.menu.orphans': 'Unlinked items',
    'session.locked.copy': 'Copy unsaved text',
    'session.locked.copied': 'Unsaved text copied to the clipboard.',
    'session.locked.copyNone': 'No text to copy was found on the page.',
    'session.locked.copyFailed':
      'The text could not be copied. Check the browser’s clipboard permission.',
    'session.locked.mustChange.title': 'You need to change your password',
    'session.locked.mustChange.body':
      'Sign-in succeeded, but you must change your password before continuing. Going to the password screen closes this page and the unsaved text is lost: copy the text first.',
    'session.locked.mustChange.go': 'Continue to change password',
    'help.card.mapWork.title': 'Working on the map',
    'help.card.mapWork.body':
      'To select several documents, click with Shift or Ctrl, drag on an empty spot or press Ctrl+A. Move the selection by dragging or with the arrow keys. The actions for a document are in its right-click menu. Right-click an empty spot and choose “Add note” or “Draw frame”. Download the map as SVG or PNG from the “…” menu. Undo, redo and “Find on map” are on the toolbar.',
    'help.card.account.title': 'Account and appearance',
    'help.card.account.body':
      'Open “My account” from the user menu at the top right. Change your password under “Password”, and choose the font size and density under “Language and accessibility”. These choices are saved in this browser. Switch the language with the TR / EN button in the top bar and the light / dark theme with the sun / moon button. On narrow screens both are in the user menu.',
  },
}
