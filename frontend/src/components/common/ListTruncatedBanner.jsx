// ============================================================================
//  ListTruncatedBanner.jsx — F2-6: sunucu sayfasız listeyi üst sınırda kestiyse (X-List-Truncated)
//  kalıcı uyarı. Kabukta ve sayıları bu listelerden hesaplayan sayfalarda (kapsama, pano) görünür.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { formatNumber } from '../../utils/format.js'
import { useListTruncated } from '../../utils/listTruncation.js'

// Sunucunun sayfasız liste tavanı (backend server.js LIST_HARD_LIMIT).
export const LIST_LIMIT = 20000
const KEYS = ['requirements', 'testCases', 'links']

export default function ListTruncatedBanner({ className = '' }) {
  const { t } = useLang()
  const cut = useListTruncated()
  const lists = cut ? KEYS.filter((k) => cut[k]) : []
  if (!lists.length) return null
  return (
    <div
      role="status"
      data-testid="list-truncated-banner"
      className={`border-b border-ui-warn/40 bg-ui-warn-bg px-4 py-2 text-[13px] text-ui-text ${className}`}
    >
      {t('tur2.list.truncated', {
        limit: formatNumber(LIST_LIMIT),
        lists: lists.map((k) => t(`tur2.list.${k}`)).join(', '),
      })}
    </div>
  )
}
