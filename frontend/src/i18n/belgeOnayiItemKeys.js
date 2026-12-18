// ============================================================================
//  belgeOnayiItemKeys.js — belge onayı: kayıt panelindeki madde onay blokları ve kapanan oy yolları (bo.item.*).
//  belgeOnayiKeys.js içinde birleştirilir; TR/EN anahtar ve yer tutucu eşitliği sınanır.
// ============================================================================
export const BO_ITEM_STRINGS = {
  tr: {
    'bo.item.title': 'Onay',
    'bo.item.inDocument': 'Bu madde {code} dokümanıyla onaylanır',
    'bo.item.inRound': 'Bu madde {code} dokümanıyla onaylanır · Tur {n} · {approved}/{total}',
    'bo.item.inApproved': 'Bu madde {code} dokümanıyla onaylanır · Tur {n} · Onaylandı',
    'bo.item.inHidden': 'Bu madde bulunduğu dokümanla onaylanır',
    'bo.item.notSent': 'Doküman henüz onaya gönderilmedi',
    'bo.item.roundWithdrawn': 'Tur {n} geri çekildi',
    'bo.item.openApproval': 'Doküman onayını açın',
    'bo.item.loose': 'Onaya göndermek için maddeyi bir dokümana yerleştirin.',
    'bo.item.place': 'Dokümana yerleştir',
    'bo.item.history': 'Önceki kararlar',
  },
  en: {
    'bo.item.title': 'Approval',
    'bo.item.inDocument': 'This item is approved with document {code}',
    'bo.item.inRound':
      'This item is approved with document {code} · Round {n} · {approved}/{total}',
    'bo.item.inApproved': 'This item is approved with document {code} · Round {n} · Approved',
    'bo.item.inHidden': 'This item is approved with its document',
    'bo.item.notSent': 'The document has not been sent for approval yet',
    'bo.item.roundWithdrawn': 'Round {n} was withdrawn',
    'bo.item.openApproval': 'Open document approval',
    'bo.item.loose': 'Place the item in a document to send it for approval.',
    'bo.item.place': 'Place in document',
    'bo.item.history': 'Earlier decisions',
  },
}
