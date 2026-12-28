const rows = [
  [
    'COMPONENT_NAME_INVALID',
    'Bileşen adı geçersiz karakter içeriyor.',
    'The component name contains an invalid character.',
  ],
  ['COMPONENT_NAME_REQUIRED', 'Bileşen adı zorunludur.', 'A component name is required.'],
  [
    'COMPONENT_NAME_TOO_LONG',
    'Bileşen adı en fazla 200 karakter olabilir.',
    'The component name can have at most 200 characters.',
  ],
  [
    'INVALID_PART_NO',
    'Stok numarası biçime uymuyor. Örnek: 123-45-6789-01 ya da 1234-56-78901.',
    'The stock number format is not valid. Example: 123-45-6789-01 or 1234-56-78901.',
  ],
  [
    'PART_NO_RETIRED',
    'Bu parça numarası çöp kutusundaki bir maddede duruyor.',
    'This part number belongs to an item in the trash.',
  ],
  [
    'COMPONENT_HAS_DEPENDENTS',
    'Bileşenin alt bileşenleri, bağlı gereksinimleri ya da dokümanları var. Silmek için onay gerekir.',
    'The component has child components, linked requirements or documents. Confirm to delete it.',
  ],
  // Ürün ağacı (08-urun-agaci-tasarimi §4): taşıma, belge bağları, seviye adları.
  [
    'COMPONENT_CYCLE',
    'Kalem kendi alt kalemine taşınamaz.',
    'An item cannot be moved under its own sub-item.',
  ],
  [
    'COMPONENT_DEPTH',
    'Ürün ağacı en çok 20 seviye derin olabilir.',
    'The product tree can be at most 20 levels deep.',
  ],
  [
    'COMPONENT_RECOVERY_MISSING',
    'Bu parça zaten geri alınmış ya da silme kaydı yok.',
    'This part was already restored, or there is no record of its deletion.',
  ],
  [
    'COMPONENT_RESTORE_CONFLICT',
    'Bağlı kayıtlar bu sırada değişti. Yeniden deneyin.',
    'The linked records changed in the meantime. Try again.',
  ],
  [
    'COMPONENT_PARENT_MISSING',
    'Önce bu parçanın üst parçasını geri alın.',
    'Restore the parent of this part first.',
  ],
  [
    'COMPONENT_NUMBER_IN_USE',
    'Bu parçanın numarasını şimdi başka bir parça kullanıyor. Önce o parçanın numarasını değiştirin.',
    'Another part now uses the number of this part. Change the number of that part first.',
  ],
  ['INVALID_MOVE', 'Bu taşıma geçersiz.', 'This move is not valid.'],
  ['COMPONENT_NOT_FOUND', 'Ürün kalemi bulunamadı.', 'The product item was not found.'],
  [
    'INVALID_DOCUMENT_SELECTION',
    'Bağlamak için geçerli en az bir doküman seçin.',
    'Select at least one valid document to link.',
  ],
  ['DOCUMENT_NOT_FOUND', 'Doküman bulunamadı.', 'The document was not found.'],
  [
    'COMPONENT_DOCUMENT_NOT_FOUND',
    'Bu doküman kaleme zaten bağlı değil.',
    'This document is not linked to the item.',
  ],
  [
    'INVALID_COMPONENT_LEVELS',
    'Seviye adları geçersiz; adları kısaltıp yeniden deneyin.',
    'The level names are not valid; shorten them and try again.',
  ],
  [
    'DUPLICATE_COMPONENT_LEVELS',
    'Seviye adları birbirinden farklı olmalıdır.',
    'Level names must be different from each other.',
  ],
  [
    'INVALID_COMPONENT_ORDER',
    'Yalnızca bu kırılımdaki bileşenleri sıralayın.',
    'Reorder components in this branch only.',
  ],
  [
    'REQUIREMENT_SELECTION_REQUIRED',
    'En az bir gereksinim seçin.',
    'Select at least one requirement.',
  ],
  [
    'INVALID_SPLIT_TITLE',
    'Parça başlığı metin olmalı ve 500 karakteri aşmamalıdır.',
    'A part title must be text and cannot exceed 500 characters.',
  ],
  [
    'SPLIT_TITLE_REQUIRED',
    'En az bir yeni parça başlığı girin.',
    'Enter at least one new part title.',
  ],
  [
    'SPLIT_LIMIT_EXCEEDED',
    'Bir gereksinim en fazla 50 parçaya bölünebilir.',
    'A requirement can be split into at most 50 parts.',
  ],
  [
    'INVALID_MERGE_SELECTION',
    'Birleştirmek için en az iki farklı gereksinim seçin.',
    'Select at least two distinct requirements to merge.',
  ],
  [
    'MERGE_LIMIT_EXCEEDED',
    'Tek seferde en fazla 500 gereksinim birleştirilebilir.',
    'At most 500 requirements can be merged at once.',
  ],
  [
    'MERGE_TYPE_MISMATCH',
    'Yalnızca aynı türdeki gereksinimler birleştirilebilir.',
    'Only requirements of the same type can be merged.',
  ],
  [
    'MERGE_PARENT_MISMATCH',
    'Yalnızca ağaçta kardeş olan gereksinimler birleştirilebilir.',
    'Only sibling requirements can be merged.',
  ],
]

export const COMPONENT_TREE_ERROR_KEYS = Object.fromEntries(
  rows.map(([code]) => [code, `err.${code}`]),
)

export const COMPONENT_TREE_ERROR_STRINGS = {
  tr: Object.fromEntries(rows.map(([code, tr]) => [COMPONENT_TREE_ERROR_KEYS[code], tr])),
  en: Object.fromEntries(rows.map(([code, , en]) => [COMPONENT_TREE_ERROR_KEYS[code], en])),
}
