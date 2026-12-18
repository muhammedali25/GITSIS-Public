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
    'dmap.menu.orphans': 'Bağsız maddeler',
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
      'Birden çok doküman seçmek için Shift ya da Ctrl ile tıklayın, boş alanda Shift ile sürükleyin ya da Ctrl+A’ya basın; seçimi sürükleyerek ya da ok tuşlarıyla taşırsınız. Bir bloğa sağ tıklayınca Aç, Özellikler, Bağ başlat, Renk, Çoğalt ve Sil gelir; bağı olan dokümanda “Bağsız maddeler” raporu da vardır. Boş alana sağ tıklayıp “Not ekle” ya da “Çerçeve ekle” ile açıklama ve grup ekleyin. Haritayı “…” menüsünden SVG ya da PNG olarak dışa aktarın; geri al / yinele ve “Haritada bul” araç çubuğundadır.',
    'help.card.account.title': 'Hesap ve görünüm',
    'help.card.account.body':
      'Sağ üstteki kullanıcı menüsünden “Hesabım”ı açın: “Parola” bölümünde parolanızı değiştirir, “Görünüm” bölümünde yazı boyutunu ve tablo yoğunluğunu seçersiniz (bu tarayıcıda saklanır). Dil üst çubuktaki TR / EN düğmesiyle, açık / koyu tema güneş / ay düğmesiyle değişir; dar ekranda ikisi de kullanıcı menüsündedir.',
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
      'To select several documents, Shift- or Ctrl-click them, Shift-drag on an empty spot, or press Ctrl+A; move the selection by dragging or with the arrow keys. Right-clicking a block offers Open, Properties, Start a link, Colour, Duplicate and Delete; a document with links also has the “Unlinked items” report. Right-click an empty spot and choose “Add note” or “Add frame” to add a remark or a group. Export the map as SVG or PNG from the “…” menu; undo / redo and “Find on map” are on the toolbar.',
    'help.card.account.title': 'Account and appearance',
    'help.card.account.body':
      'Open “My account” from the user menu at the top right: change your password in the “Password” section, and choose the font size and table density under “Appearance” (saved in this browser). Switch the language with the TR / EN button in the top bar and the light / dark theme with the sun / moon button; on narrow screens both are in the user menu.',
  },
}
