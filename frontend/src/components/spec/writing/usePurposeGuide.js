import { useEffect, useMemo, useState } from 'react'
import { get } from '../../../services/apiClient.js'
import { purposeSections } from './purposeGuide.js'

export function usePurposeGuide(projectId, doc, nodes, lang) {
  const [summary, setSummary] = useState(null)
  const documentId = doc?.id
  const key = doc?.purposeKey
  const guide = doc?.purposeGuide
  const hasAutomatic = guide?.some((entry) => entry.nodeId && entry.auto)
  useEffect(() => {
    if (!projectId || !documentId || !key || !hasAutomatic) return
    let active = true
    const path =
      '/projects/' +
      encodeURIComponent(projectId) +
      '/spec-documents/' +
      encodeURIComponent(documentId) +
      '/purpose-summary'
    const timer = setTimeout(() => {
      get(path)
        .then((result) => {
          if (active && result?.purposeKey === key) setSummary({ guide, counts: result.counts })
        })
        .catch(() => {
          // A partial reader can still use the visible sections and writing tips.
          if (active) setSummary(null)
        })
    }, 300)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [projectId, documentId, key, guide, hasAutomatic])
  return useMemo(() => {
    if (!guide || summary?.guide !== guide) return purposeSections(doc, nodes, lang)
    const purposeGuide = guide.map((section) => ({
      ...section,
      autoCount: summary.counts?.[section.key],
    }))
    return purposeSections({ ...doc, purposeGuide }, nodes, lang)
  }, [doc, guide, nodes, lang, summary])
}
