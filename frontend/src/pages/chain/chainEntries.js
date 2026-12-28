// ============================================================================
//  chainEntries.js — Belge zinciri ekranlarının (içe alma, yakalama kuralları, Bağ matrisi)
//  kayıt defteri girdileri. src/shell/chainPages.js bunları CHAIN_PAGES'e katar.
//  Girdi: { key, workspace, labelKey, Component, fill?, ownTitle?, permission? }
// ============================================================================
import { lazy } from 'react'

export const CHAIN_ENTRIES = [
  {
    key: 'ingestion',
    workspace: 'outputs',
    // 2b-3 (K-1): gezintide yalnız "İçe aktar" merkezi görünür; sihirbaz adresi aynen çalışır.
    hidden: true,
    labelKey: 'chain.nav.ingestion',
    Component: lazy(() => import('./IngestionPage.jsx')),
    fill: true,
    ownTitle: true,
    permission: { key: 'ingest_document' },
  },
  {
    key: 'capture-rules',
    workspace: 'outputs',
    // 7a: İçe aktar merkezinden ve müşteri belgesi sihirbazından açılır; gezintide ayrı giriş yoktur.
    hidden: true,
    labelKey: 'tpl.cap.nav',
    Component: lazy(() => import('./CaptureRulesPage.jsx')),
    fill: true,
    ownTitle: true,
    permission: { key: 'read' },
  },
  {
    // V6: tek "Bağ matrisi" — Teknik İster Doğrulama Matrisi, Gereksinim İzlenebilirlik Matrisi ve
    // Doğrulama Matrisi bu sayfanın hazır görünümleridir. Dokümanlar menüsünde Bağlantı merkezi'nin
    // altındadır; Çıktılar sayfası ve palet hazır görünümleri açar. Eski sayfa adları (`compliance`, `trace-matrix-report`,
    // `verification-matrix`) ve `document-types` (Proje ayarları › Belge tipleri) App.jsx'te
    // utils/matrixUrl.MATRIX_PAGE_ALIASES ile buraya / ayarlara yönlendirilir; eski sayfa
    // bileşenleri diskte kalır ama yönlendirilmez (S16'da silinir).
    key: 'link-matrix',
    workspace: 'docs',
    navAfter: 'link-workbench',
    labelKey: 'matrix.title',
    navLabelKey: 'shell.nav.linkTable',
    // Okuma izni sayfanın kendisinde (NoReadAccess) ve sunucudadır; eski matris girdileri gibi
    // kayıtta izin anahtarı yoktur.
    Component: lazy(() => import('../matrix/LinkMatrixPage.jsx')),
    fill: true,
    ownTitle: true,
  },
]
