import { useEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { listComponentDocuments, listComponents } from '../../services/productTreeService.js'

// Use the same permission-filtered pairs and items as the product tree.
// A matching stock number, including one in the current draft, is not a link.
export default function DocumentCatalogItems({ projectId, doc }) {
  const { can, currentUser } = useSafeAuth()
  if (!currentUser?.id || !can?.('read') || !projectId || !doc?.id) return null
  if (doc.projectId && doc.projectId !== projectId) return null
  return (
    <CatalogItems
      key={JSON.stringify([currentUser.id, projectId, doc.id])}
      projectId={projectId}
      documentId={doc.id}
    />
  )
}

function CatalogItems({ projectId, documentId }) {
  const { t } = useLang()
  const [items, setItems] = useState(null)
  useEffect(() => {
    let active = true
    async function load() {
      const pairs = await listComponentDocuments(projectId)
      if (!active) return
      const ids = new Set(
        pairs.filter((pair) => pair.documentId === documentId).map((pair) => pair.componentId),
      )
      const rows = ids.size ? await listComponents(projectId) : []
      if (active) {
        setItems(
          rows.filter(
            (item) => ids.has(item.id) && (!item.projectId || item.projectId === projectId),
          ),
        )
      }
    }
    load().catch(() => {
      if (active) setItems(false)
    })
    return () => {
      active = false
    }
  }, [projectId, documentId])

  return (
    <section className="text-[13px] text-ui-text-2" data-testid="props-catalog-items">
      <h3 className="font-semibold text-ui-text">{t('spec.props.parts')}</h3>
      {items === null ? (
        <p role="status">{t('app.loading')}</p>
      ) : items === false ? (
        <p role="status">{t('spec.s.couldNotLoadLinks')}</p>
      ) : items.length ? (
        <ul className="max-h-28 list-disc overflow-auto pl-5 [overflow-wrap:anywhere]">
          {items.map((item) => (
            <li key={item.id}>{[item.partNo, item.name].filter(Boolean).join(' · ')}</li>
          ))}
        </ul>
      ) : (
        <p>{t('spec.props.partsNone')}</p>
      )}
    </section>
  )
}
