import { useMemo, useState } from 'react'
import { useApp } from '../../../context/AppContext.jsx'
import { useAuth } from '../../../context/AuthContext.jsx'
import { useLang } from '../../../context/LanguageContext.jsx'
import ReferenceList from './ReferenceList.jsx'
import StandardCatalog from './StandardCatalog.jsx'
import { buildManualComponentTree } from '../../../utils/components.js'
import { getModel } from '../../../utils/dataModelStore.js'
import { canManageRequirementLinks } from '../../../utils/linkPermissions.js'
import { componentKeyOf } from '../../../utils/permissions.js'
import Modal from '../../common/Modal.jsx'
import LinkManager from '../../traceability/LinkManager.jsx'
import { Button, Input } from '../../ui/index.js'
import { productTreeBody, requirementReference } from './purposeGuide.js'

function References({ projectId, doc, onOpen, canManage, onClose }) {
  const { t } = useLang()
  return (
    <>
      {doc.linkedReferences?.length ? (
        <ReferenceList rows={doc.linkedReferences} onOpen={onOpen} />
      ) : (
        <p>{t('spec.s.noLinkedDocuments')}</p>
      )}
      {canManage && (
        <StandardCatalog projectId={projectId} documentId={doc.id} onLinked={onClose} />
      )}
    </>
  )
}

function ProductTree({ doc, onInsert }) {
  const { components = [] } = useApp()
  const { t } = useLang()
  const lines = useMemo(() => {
    const tree = buildManualComponentTree(
      components.filter(
        (c) => !c.deletedAt && c.clearanceLevel != null && c.clearanceLevel <= doc.clearanceLevel,
      ),
    )
    return Array.from(tree.infoById, ([id, { outline }]) => {
      const c = tree.byId.get(id)
      return [outline, c.partNo, c.name].filter(Boolean).join(' · ')
    })
  }, [components, doc.clearanceLevel])
  if (!lines.length) return <p>{t('spec.s.noComponentsAvailableAtThisClassification')}</p>
  return (
    <>
      <ul className="mb-3 max-h-72 overflow-auto">
        {lines.map((line) => (
          <li key={line} className="py-0.5">
            {line}
          </li>
        ))}
      </ul>
      {onInsert && (
        <Button variant="primary" onClick={() => onInsert(productTreeBody(lines))}>
          {t('spec.s.insertASnapshotAsText')}
        </Button>
      )}
    </>
  )
}

function Records({ tests, nodes, doc, onTest, onInsert, onClose }) {
  const { requirements = [], testCases = [] } = useApp()
  const { can, isProjectLead } = useAuth()
  const { lang, t } = useLang()
  const en = lang === 'en'
  const [query, setQuery] = useState('')
  const [subjectId, setSubjectId] = useState(null)
  const placed = useMemo(
    () =>
      new Map(
        nodes.flatMap((n) => {
          const id = n.requirementId || n.testCaseId
          return id ? [[id, n.id]] : []
        }),
      ),
    [nodes],
  )
  const rows = useMemo(() => {
    const available = []
    const add = (row, kind) => {
      const component = componentKeyOf(kind, row.type)
      if (row.deletedAt || !can('read', component)) return
      const nodeId = placed.get(row.id)
      const manage =
        !tests &&
        nodeId &&
        (!row.locked || isProjectLead) &&
        (kind === 'test'
          ? can('link_verifies', component)
          : canManageRequirementLinks({ model: getModel(), can, row }))
      const cite =
        kind === 'requirement' &&
        row.text_id &&
        row.clearanceLevel != null &&
        row.clearanceLevel <= doc.clearanceLevel
      if (tests || manage || cite) available.push({ row, kind, nodeId, manage, cite })
    }
    if (!tests) for (const row of requirements) add(row, 'requirement')
    for (const row of testCases) if (tests || placed.has(row.id)) add(row, 'test')
    return available.sort((a, b) => Number(Boolean(b.nodeId)) - Number(Boolean(a.nodeId)))
  }, [tests, requirements, testCases, placed, can, isProjectLead, doc.clearanceLevel])
  const subject = rows.find(({ row, manage }) => manage && row.id === subjectId)
  if (subject && onInsert)
    return <LinkManager open subject={subject.row} subjectKind={subject.kind} onClose={onClose} />
  const lower = (s) => s.toLocaleLowerCase(en ? 'en' : 'tr')
  const search = lower(query.trim())
  const matches = rows.filter(({ row }) =>
    lower(`${row.text_id} ${row.title || ''}`).includes(search),
  )
  const hint = t('spec.s.searchByIdOrTitleLabel')
  return (
    <Modal
      open
      onClose={onClose}
      maxWidth="max-w-xl"
      title={tests ? t('spec.s.projectTests') : t('spec.s.linkRequirement')}
      subtitle={tests ? doc.title : t('spec.s.manageTraceabilityForItemsInThis')}
    >
      <Input
        autoFocus
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={hint}
        aria-label={hint}
      />
      <ul className="mt-2 max-h-80 divide-y divide-ui-line overflow-auto text-[13px]">
        {matches.slice(0, 50).map(({ row, nodeId, manage, cite }) => (
          <li key={row.id} className="flex flex-wrap items-center gap-2 py-2">
            <span className="min-w-32 flex-1 break-words">
              <strong>{row.text_id}</strong> {row.title}
              {nodeId && (
                <small className="block text-ui-text-3">{t('spec.s.inThisDocument')}</small>
              )}
            </span>
            {tests && (
              <Button size="sm" onClick={() => onTest(row.id, nodeId)}>
                {t('spec.s.review')}
              </Button>
            )}
            {onInsert && manage && (
              <Button size="sm" onClick={() => setSubjectId(row.id)}>
                {t('tbl.manageLinks')}
              </Button>
            )}
            {onInsert && cite && (
              <Button size="sm" onClick={() => onInsert(requirementReference(row))}>
                {t('spec.s.insertCitation')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {matches.length === 0 && <p>{t('spec.s.noMatchingRecords')}</p>}
      {matches.length > 50 && <p>{t('spec.s.showingTheFirst50RefineYour')}</p>}
    </Modal>
  )
}

export default function SectionResources({
  section,
  projectId,
  canManageStandards,
  doc,
  nodes,
  onClose,
  onInsert,
  onTest,
  onOpen,
}) {
  const { t } = useLang()
  if (section.action === 'links' || section.action === 'tests')
    return (
      <Records
        tests={section.action === 'tests'}
        doc={doc}
        nodes={nodes}
        onClose={onClose}
        onTest={onTest}
        onInsert={section.action === 'links' ? onInsert : null}
      />
    )
  const tree = section.action === 'components'
  return (
    <Modal
      open
      onClose={onClose}
      subtitle={section.title}
      title={tree ? t('spec.s.projectProductTree') : t('spec.s.linkedDocuments')}
    >
      <div className="text-[13px] text-ui-text">
        {tree ? (
          <ProductTree doc={doc} onInsert={onInsert} />
        ) : (
          <References
            projectId={projectId}
            doc={doc}
            onOpen={onOpen}
            canManage={canManageStandards}
            onClose={onClose}
          />
        )}
      </div>
    </Modal>
  )
}
