// ============================================================================
//  productTreeEntries.js — "Ürün ağacı" sayfası (Belgeler çalışma alanı). `src/shell/chainPages.js`
//  CHAIN_PAGES'e katar; alt gezintide "Belge haritası"nın hemen yanında görünür (navAfter).
//  Menüde yalnız "Mühendislik ekranları" modülü açıkken görünür. Adres ve yetki değişmez, eski
//  'components' adresi de buraya gelir.
// ============================================================================
import { lazy } from 'react'

export const PRODUCT_TREE_ENTRIES = [
  {
    key: 'product-tree',
    workspace: 'docs',
    labelKey: 'pt.nav',
    subKey: 'pt.sub',
    Component: lazy(() => import('./ProductTreePage.jsx')),
    permission: { key: 'read' },
    feature: 'engineering',
    navAfter: 'spec-documents',
  },
]
