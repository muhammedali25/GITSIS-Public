// Kabuk, tam yükseklik sayfasına kenar boşluğu vermez. Üst boşluğun bir bölümünü Modern'de kendisi
// bırakır (`--gx-gap`); başlık satırı öbür sayfalarla aynı yerde başlasın diye o pay düşülür.
export const FILL_PAGE = 'px-3 pb-3 pt-[max(0px,calc(0.5rem-var(--gx-gap,0px)))]'

// Tam yükseklik sayfasının kayan gövdesi: kaydırma çubuğu ekranın kenarında durur, odak halkası kesilmez.
// 12 px'lik sağ payın 10'u çubuğundur, çubuk çıkınca içerik daralmaz.
export const FILL_SCROLL =
  '-mx-3 -mb-3 min-h-0 flex-1 overflow-auto px-3 pb-6 [scrollbar-gutter:stable] [@media(hover:hover)]:pr-0.5'

// Liste, tablo ve form sayfalarının hepsi bütün genişliği kullanır.
export const FORM_PAGE = 'space-y-3'

// Form kartları iki eşit sütundadır, aynı sıradakiler aynı boydadır. Dar ekranda tek sütuna iner.
export const FORM_GRID = 'grid gap-3 lg:grid-cols-2'

// Liste kartının üst şeridi. Seçim kutusu ve yazı, satırlardakiyle aynı düşey çizgilerde başlar.
export const LIST_HEAD =
  'flex min-h-11 flex-wrap items-center gap-x-3 gap-y-2 border-b border-ui-line bg-ui-surface-2 px-4 py-1.5 last:border-b-0'

// Ad ve değer satırları (44 px): ad solda, değer ya da alan sağ kenarda.
export const ROWS = 'divide-y divide-ui-line'
export const ROW = 'flex min-h-11 flex-wrap items-center justify-between gap-x-6 gap-y-2 py-1.5'

// Çok satırlı alan; tek satırlı alanlarla (ui/Input) aynı yazı, kenar ve köşe.
export const TEXTAREA =
  'ui-focus block w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px] leading-5 text-ui-text placeholder:text-ui-text-3 disabled:opacity-60'

// Satır içindeki seçim: kenarı yalnız üzerine gelince ya da odakta görünür, yazısı öbür satırların
// düz yazısıyla aynı çizgide başlar.
export const QUIET_SELECT =
  '-ml-[11px] !w-auto max-w-full !border-transparent !bg-transparent hover:!border-ui-field focus-visible:!border-ui-field'

// Tablo hücreleri (44 px satır): yazı, düğme ve kutular satırın ilk satırında aynı orta çizgidedir.
export const TABLE = 'w-full text-left text-[13px] leading-5 text-ui-text-2'
export const TD = 'px-4 py-3 align-top'
export const TD_TOOL = 'px-4 py-1.5 align-top [&>*]:align-top'
export const TH = 'whitespace-nowrap px-4 font-semibold'

// Sekme şeridi sığmazsa satır kırmaz, kendi içinde kayar. `pb-px` seçili çizginin kesilmesini önler.
export const TAB_STRIP = 'max-w-full overflow-x-auto pb-px [scrollbar-width:none]'
