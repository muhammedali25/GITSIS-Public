// ============================================================================
//  useDocumentScope.js — Tablolarda "Belge" sütunu/süzgeci ve Belge | Tablo geçişi (2b-3, K-2).
//  Yerleşim bilgisi liste uçlarında yoktur (yalnız tek kayıt ucunda); bu yüzden projenin belgeleri ve
//  düğümleri bir kez okunur (60 sn önbellek, en çok 30 belge, 4 paralel) ve istemcide birleştirilir.
//  URL: ?doc=<belgeId>[&view=table]. Süzgeç etkinken satırlar belge sırasıyla gelir (kullanıcı kendi
//  sıralamasını seçmediyse) ve "Belge" sütunu otomatik görünür.
// ============================================================================
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useInRouterContext, useSearchParams } from 'react-router-dom'
import { getSpecDocument, listSpecDocuments } from '../services/specDocumentsService.js'
import { orderByPlacement, placementsOf } from '../utils/docTable.js'

const TTL_MS = 60000
const MAX_DOCS = 30
const PARALLEL = 4
const cache = new Map() // projectId -> { at, documents, nodesByDoc }
const NO_PARAMS = new URLSearchParams()
const noop = () => {}

function useMaybeSearchParams() {
  const inRouter = useInRouterContext()
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return inRouter ? useSearchParams() : [NO_PARAMS, noop]
}

async function fetchAll(projectId) {
  const res = await listSpecDocuments(projectId)
  const documents = (Array.isArray(res?.data) ? res.data : []).slice(0, MAX_DOCS)
  const nodesByDoc = new Map()
  let next = 0
  const worker = async () => {
    while (next < documents.length) {
      const d = documents[next++]
      try {
        const full = await getSpecDocument(projectId, d.id)
        nodesByDoc.set(d.id, full?.nodes || [])
      } catch {
        nodesByDoc.set(d.id, [])
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(PARALLEL, documents.length) }, worker))
  return { at: Date.now(), documents, nodesByDoc }
}

export function invalidateDocumentScope(projectId) {
  cache.delete(projectId)
}

export function useDocumentScope({ projectId, enabled = true }) {
  const [params, setParams] = useMaybeSearchParams()
  const docParam = params.get('doc') || ''
  const [data, setData] = useState(() => (projectId ? cache.get(projectId) || null : null))

  useEffect(() => {
    if (!projectId || !enabled) return undefined
    const hit = cache.get(projectId)
    if (hit && Date.now() - hit.at < TTL_MS) {
      setData(hit)
      return undefined
    }
    let alive = true
    fetchAll(projectId)
      .then((d) => {
        cache.set(projectId, d)
        if (alive) setData(d)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [projectId, enabled])

  const documents = data?.documents || []
  const placements = useMemo(
    () => (data ? placementsOf(data.documents, data.nodesByDoc) : new Map()),
    [data],
  )
  const doc = documents.find((d) => d.id === docParam) || null
  const docNodes = (doc && data?.nodesByDoc.get(doc.id)) || []
  const placementFor = useCallback((row) => placements.get(row?.id) || null, [placements])
  const active = Boolean(docParam && doc)

  const matches = useCallback(
    (row) => !active || placements.get(row.id)?.documentId === docParam,
    [active, placements, docParam],
  )
  const filterRows = useCallback(
    (rows) => (active ? rows.filter((r) => placements.get(r.id)?.documentId === docParam) : rows),
    [active, placements, docParam],
  )
  const orderRows = useCallback(
    (rows, userSorted) => (active && !userSorted ? orderByPlacement(rows, placementFor) : rows),
    [active, placementFor],
  )
  const setDoc = useCallback(
    (id) =>
      setParams(
        (p) => {
          const n = new URLSearchParams(p)
          if (id) {
            n.set('doc', id)
            n.set('view', 'table')
          } else {
            n.delete('doc')
            n.delete('view')
          }
          return n
        },
        { replace: true },
      ),
    [setParams],
  )
  /** Sütun anahtarlarına "document" ekler (süzgeç etkinse kodun hemen yanına). */
  const withDocColumn = useCallback(
    (keys) => {
      if (!active || !Array.isArray(keys) || keys.includes('document')) return keys
      const at = keys.indexOf('title')
      const i = at >= 0 ? at + 1 : Math.min(1, keys.length)
      return [...keys.slice(0, i), 'document', ...keys.slice(i)]
    },
    [active],
  )

  return {
    docParam,
    active,
    doc,
    documents,
    docNodes,
    placementFor,
    filterRows,
    matches,
    orderRows,
    setDoc,
    withDocColumn,
    loaded: Boolean(data),
  }
}
