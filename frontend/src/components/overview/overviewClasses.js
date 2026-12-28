// Genel Bakış kartlarının ortak ölçüleri. İç boşluk yoğunluk tercihine göre değişir.
export const CARD = 'card min-w-0 p-[var(--ov-pad,1rem)]'
export const CARD_TITLE = 'text-sm font-bold text-ui-text'

// Son satırın kendi iç boşluğu kartın alt boşluğundan sayılır.
export const CARD_LIST = '-mb-2 mt-2 divide-y divide-ui-line'
// Tek ve iki satırlı kayıtlar aynı boydadır; yan yana iki listenin çizgileri karşılıklı durur.
export const CARD_ROW =
  'ov-row flex min-h-[3.25rem] w-full min-w-0 items-center gap-2 py-2 text-start text-sm'
// Boş kart iki satırlık yer tutar, yanındaki listeyle ve yüklenirkenki hâliyle aynı boydadır.
export const CARD_EMPTY = '-mb-2 mt-2 min-h-[6.5625rem] flex-1 !gap-1 !px-0 !py-0'

// Kart içindeki iş kutusuz yazıdır, zemini üzerine gelince belirir ve satırı yükseltmez.
export const CARD_LINK =
  'ui-focus -my-1 inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded px-2 text-xs font-semibold text-ui-accent-soft-fg hover:bg-ui-accent-soft'

// Okun sağındaki boş pay alınır, ucu yazıların bittiği çizgide durur. Pay yöne göre değişir.
export const ROW_ARROW = '-mr-[5px] shrink-0 text-ui-text-3'
export const LINK_ARROW = '-mr-[5px] shrink-0'
export const foldArrow = (open) => `-mr-[3px] shrink-0 ${open ? '-rotate-90' : 'rotate-90'}`

// Tek işlik kart: bütün satır düğmedir, boyu sayı kartlarıyla aynıdır.
export const CARD_LINE =
  'ui-focus flex min-h-12 w-full items-center justify-between gap-2 px-[var(--ov-pad,1rem)] text-start text-[13px] font-medium text-ui-text hover:bg-ui-surface-2'
