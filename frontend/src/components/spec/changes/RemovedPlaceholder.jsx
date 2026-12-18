// ============================================================================
//  RemovedPlaceholder.jsx — Karşılaştırma noktasından sonra silinmiş bloğun eski yerindeki soluk
//  yer tutucu: "Silindi" etiketi, silinen başlık / metin (sunucunun removedSnapshot'ı), kim ve ne
//  zaman. Yalnız "Değişiklikler" açıkken çizilir. Belge ağacında (role=tree) devre dışı bir
//  ağaç öğesidir (odak almaz, ekran okuyucu "Silinen blok: …" okur).
// ============================================================================
import { useLang } from '../../../context/LanguageContext.jsx'
import { formatDateTime, stripHtml } from '../../../utils/format.js'
import { Badge } from '../../ui/index.js'
import { authorColor, authorsText, fieldAuthors } from './changeModel.js'
import '../../../styles/motion-changes.css'

export default function RemovedPlaceholder({ block, level = 1 }) {
  const { t } = useLang()
  const snap = block.removedSnapshot || {}
  // Silen kişi(ler): silme kayıtları; yoksa bloğun düzenleyenleri.
  const removes = (block.edits || []).filter((e) => e.itemKind === 'remove')
  const who = fieldAuthors(null, null, removes.length ? { edits: removes } : block)
  const names = authorsText(who.authors)
  const name = [snap.code || block.code, snap.title || snap.heading || block.title]
    .filter(Boolean)
    .join(' — ')
  const body = stripHtml(snap.body || '')
  const label = t('bd.removed.label', { name: name || t(`spec.kind.${block.kind || snap.kind}`) })
  return (
    <div
      role="treeitem"
      aria-level={level}
      aria-disabled="true"
      aria-selected="false"
      tabIndex={-1}
      aria-label={[label, names, who.at ? formatDateTime(who.at) : ''].filter(Boolean).join(' · ')}
      className={`tc-removed tc-c${authorColor(who.lead?.userId)} relative rounded-md border border-dashed border-ui-line bg-ui-surface-2/60 px-3 py-1.5 text-[13px] text-ui-text-3`}
      data-testid={`tc-removed-${block.nodeId || name}`}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone="err" glyph="−">
          {t('bd.change.removed')}
        </Badge>
        {name && <del className="tc-del">{name}</del>}
        {names && (
          <span className="text-xs">
            · {names}
            {who.at ? ` · ${formatDateTime(who.at)}` : ''}
          </span>
        )}
      </div>
      {body && (
        <p className="mt-1 line-clamp-2">
          <del className="tc-del">{body}</del>
        </p>
      )}
    </div>
  )
}
