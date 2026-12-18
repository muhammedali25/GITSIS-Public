// ============================================================================
//  productTreeEntries.js — "Ürün ağacı" sayfası (Belgeler çalışma alanı). `src/shell/chainPages.js`
//  CHAIN_PAGES'e katar; alt gezintide "Belge haritası"nın hemen yanında görünür (navAfter).
//  Okuma yetkisi olan herkese açıktır (uzman modül değildir); eski 'components' adresi buraya gelir.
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
    navAfter: 'spec-documents',
  },
]
