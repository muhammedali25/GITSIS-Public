import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import {
  GlossaryOccurrencesContext,
  GlossaryOccurrencesProvider,
} from '../../rich/glossaryOccurrences.jsx'
import { SPEC_BOX } from '../WritingLayout.jsx'
import { abbreviationKey, draftDictionary, draftMatches } from '../abbreviationTerms.js'

const DraftContext = createContext(null)
const RowsContext = createContext(null)

export function abbreviationHeadingId(doc, nodes) {
  const bound = doc?.purposeGuide?.find((s) => s.key === 'kisaltmalar')?.nodeId
  return (
    nodes?.find((n) => n.id === bound && n.kind === 'heading')?.id ??
    nodes?.find(
      (n) =>
        n.kind === 'heading' &&
        (n.heading?.trim().toLocaleLowerCase('tr') === 'kısaltmalar' ||
          /^abbreviations$/iu.test(n.heading?.trim())),
    )?.id
  )
}

// Only the list subscribes to provisional matches, never the entire document.
export function WritingTermsProvider({
  projectId,
  documentId,
  headingId,
  glossary,
  version,
  children,
}) {
  const [draft, setDraft] = useState(null)
  const writer = useMemo(
    () => ({
      projectId,
      documentId,
      headingId,
      setDraft,
      dictionary: draftDictionary(glossary, projectId),
    }),
    [projectId, documentId, headingId, glossary],
  )
  return (
    <DraftContext.Provider value={writer}>
      <RowsContext.Provider value={draft?.writer === writer ? draft : null}>
        <GlossaryOccurrencesProvider documentId={documentId} version={version}>
          {children}
        </GlossaryOccurrencesProvider>
      </RowsContext.Provider>
    </DraftContext.Provider>
  )
}

export function useWritingAbbreviations(node, values, dirty) {
  const writer = useContext(DraftContext)
  const { title, heading, description, body } = values
  const id =
    node.requirementId || node.requirement?.id || node.testCaseId || node.testCase?.id || node.id
  const list =
    node.attributes?.abbreviationList ||
    (writer?.headingId && (node.id === writer.headingId || node.parentNodeId === writer.headingId))
  useEffect(() => {
    if (!writer || !dirty || list || !writer.dictionary.size) return
    const timer = setTimeout(() => {
      const matches = draftMatches(writer.dictionary, { title, heading, description, body })
      writer.setDraft({ id, matches, writer })
    }, 180)
    return () => clearTimeout(timer)
  }, [id, writer, dirty, list, title, heading, description, body])
  useEffect(() => {
    if (!writer || !dirty || list) return
    return () => writer.setDraft((d) => (d?.id === id && d.writer === writer ? null : d))
  }, [id, writer, dirty, list])
}

export function WritingAbbreviations({ onEdit, standalone }) {
  const index = useContext(GlossaryOccurrencesContext)
  const draft = useContext(RowsContext)
  const { t, lang } = useLang()
  const en = lang === 'en'
  const rows = useMemo(() => {
    const defined = new Set(index?.definedAbbreviations)
    const result = new Map()
    for (const row of index?.automaticAbbreviations || []) {
      if (draft && row.sources?.length === 1 && row.sources[0] === draft.id) continue
      result.set(abbreviationKey(row.abbreviation), row)
    }
    for (const [key, row] of draft?.matches || []) {
      if (!defined.has(key) && !result.has(key)) result.set(key, row)
    }
    return [...result.values()].sort((a, b) =>
      a.abbreviation.localeCompare(b.abbreviation, en ? 'en' : 'tr'),
    )
  }, [index, draft, en])
  if (!rows.length) return null
  const title = t('spec.s.abbreviations')
  return (
    <section aria-label={title} className={`${SPEC_BOX} !pb-3`}>
      <div className="flex flex-wrap items-center gap-2 text-xs text-ui-text-2">
        {standalone && <strong>{title}</strong>}
        {t('spec.s.fromProjectGlossary')} · {rows.length}
        {draft && <span>{t('spec.s.includesUnsavedText')}</span>}
        {onEdit && !draft && (
          <button type="button" className="ui-focus text-ui-accent underline" onClick={onEdit}>
            {t('spec.s.reviewAbbreviations')}
          </button>
        )}
      </div>
      <dl className="mt-1 grid max-h-44 grid-cols-[minmax(4rem,25%)_1fr] gap-x-3 gap-y-1 overflow-auto break-words">
        {rows.map(({ abbreviation, expansion }) => (
          <div key={abbreviation} className="contents">
            <dt className="font-semibold">{abbreviation}</dt>
            <dd>{expansion}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
