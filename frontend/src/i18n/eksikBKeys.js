// eksikBKeys.js — eksik ve eleştiri listesi düzeltmeleri, paket B. translations.js içine kayıtlıdır.
//  U7/U8 belge bildirimleri, U9 blok menüsü, U23 "Belge" kısayol grubu, U24/U27 ana hat çekmecesi.
export const EKSIK_B_STRINGS = {
  tr: {
    // U9: başlık ve metin blokları madde değildir; kaldırılınca korunacak bir madde yoktur.
    'spec.act.removeBlock': 'Dokümandan kaldır…',
    // U7 + U8: belge düzenleyicinin eylem bildirimi.
    'spec.toast.unfiled': '{name} dokümandan kaldırılıp “Dokümansız maddeler” bölümüne taşındı.',
    'spec.toast.unfiledLink': 'Dokümansız maddeleri açın',
    'spec.toast.moved': 'Blok taşındı.',
    'spec.toast.undo': 'Geri al',
    'spec.toast.undone': 'Geri alındı.',
    'spec.toast.removed':
      '“{name}” dokümandan kaldırıldı. Çöp Kutusu’ndan da geri yükleyebilirsiniz.',
    'spec.toast.undoReason': 'Kaldırma işlemi geri alındı',
    'spec.toast.close': 'Bildirimi kapat',
    // U27: dar ekranda içindekiler, arama ve Değiştir çekmecesi ("ana hat" sözlükte baseline için yasak).
    'spec.outline.open': 'İçindekiler',
    'spec.outline.drawer': 'İçindekiler, arama ve değiştirme',
    // U23: "?" kısayol listesinde belge grubu.
    'shell.sc.group.document': 'Doküman',
    'spec.sc.next': 'Sonraki blok',
    'spec.sc.prev': 'Önceki blok',
    'spec.sc.edit': 'Seçili bloğu düzenle',
    'spec.sc.moveUp': 'Bloğu yukarı taşı',
    'spec.sc.moveDown': 'Bloğu aşağı taşı',
    'spec.sc.remove': 'Dokümandan kaldır',
    'spec.sc.add': 'Ekle menüsünü aç',
    'spec.sc.check': 'Bloğu seç ya da seçimi kaldır',
    'spec.sc.search': 'Dokümanda ara',
    'spec.sc.replace': 'Değiştir',
    'spec.sc.focus': 'Odak modunu aç / kapat',
    'spec.sc.key.Space': 'Boşluk',
  },
  en: {
    'spec.act.removeBlock': 'Remove from document…',
    'spec.toast.unfiled': '{name} was removed from the document and moved to Unfiled items.',
    'spec.toast.unfiledLink': 'Open unfiled items',
    'spec.toast.moved': 'Block moved.',
    'spec.toast.undo': 'Undo',
    'spec.toast.undone': 'Undone.',
    'spec.toast.removed':
      '“{name}” was removed from the document. You can also restore it from the trash.',
    'spec.toast.undoReason': 'Removal undone',
    'spec.toast.close': 'Dismiss the notification',
    'spec.outline.open': 'Contents',
    'spec.outline.drawer': 'Contents, search and replace',
    'shell.sc.group.document': 'Document',
    'spec.sc.next': 'Next block',
    'spec.sc.prev': 'Previous block',
    'spec.sc.edit': 'Edit the selected block',
    'spec.sc.moveUp': 'Move the block up',
    'spec.sc.moveDown': 'Move the block down',
    'spec.sc.remove': 'Remove from document',
    'spec.sc.add': 'Open the Add menu',
    'spec.sc.check': 'Select or deselect the block',
    'spec.sc.search': 'Search in document',
    'spec.sc.replace': 'Replace',
    'spec.sc.focus': 'Turn focus mode on / off',
    'spec.sc.key.Space': 'Space',
  },
}
