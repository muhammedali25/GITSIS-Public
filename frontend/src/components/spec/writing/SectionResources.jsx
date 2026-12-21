import { useEffect, useMemo, useState } from 'react'
import { useApp } from '../../../context/AppContext.jsx'
import { useAuth } from '../../../context/AuthContext.jsx'
import { useLang } from '../../../context/LanguageContext.jsx'
import { getDocumentMap } from '../../../services/documentMapService.js'
import { buildManualComponentTree } from '../../../utils/components.js'
import { getModel } from '../../../utils/dataModelStore.js'
import { canManageRequirementLinks } from '../../../utils/linkPermissions.js'
import { componentKeyOf } from '../../../utils/permissions.js'
import Modal from '../../common/Modal.jsx'
import LinkManager from '../../traceability/LinkManager.jsx'
import { Button, Input } from '../../ui/index.js'
import { productTreeBody, referenceDocuments, requirementReference } from './purposeGuide.js'

function References({ projectId, doc, onOpen }) {
  const { lang, t } = useLang()
  const [rows, setRows] = useState(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    getDocumentMap(projectId).then(
      (map) => {
        if (active) setRows(referenceDocuments(map, doc.id))
      },
      () => {
        if (active) setFailed(true)
      },
    )
    return () => {
      active = false
    }
  }, [projectId, doc.id])
  if (failed) return <p role="alert">{t('spec.view.error')}</p>
  if (!rows) return <p role="status">{t('app.loading')}</p>
  if (!rows.length) return <p>{lang === 'en' ? 'No linked documents.' : 'Bağlı doküman yok.'}</p>
  return (
    <ul className="divide-y divide-ui-line">
      {rows.map((row) => (
        <li key={row.id}>
          <button
            type="button"
            className="ui-focus py-2 text-left text-ui-accent-soft-fg hover:underline"
            onClick={() => onOpen(row.id)}
          >
            {[row.code, row.title, row.versionLabel].filter(Boolean).join(' · ')}
          </button>
        </li>
      ))}
    </ul>
  )
}

function ProductTree({ doc, onInsert }) {
  const { components = [] } = useApp()
  const { lang } = useLang()
  const en = lang === 'en'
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
  if (!lines.length)
    return (
      <p>
        {en
          ? 'No components available at this classification.'
          : 'Bu gizlilik düzeyinde gösterilebilecek bileşen yok.'}
      </p>
    )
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
          {en ? 'Insert a snapshot as text' : 'Mevcut ağacı metin olarak ekle'}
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
  const hint = en ? 'Search by ID or title' : 'Kod veya başlık ara'
  return (
    <Modal
      open
      onClose={onClose}
      maxWidth="max-w-xl"
      title={
        tests
          ? en
            ? 'Project tests'
            : 'Proje testleri'
          : en
            ? 'Link requirement'
            : 'Gereksinim bağla'
      }
      subtitle={
        tests
          ? doc.title
          : en
            ? 'Manage traceability for items in this document or cite a requirement in the section text.'
            : 'Dokümandaki maddelerin izlenebilirlik bağlarını yönetin veya bölüm metninde bir gereksinime atıf yapın.'
      }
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
                <small className="block text-ui-text-3">
                  {en ? 'In this document' : 'Bu dokümanda'}
                </small>
              )}
            </span>
            {tests && (
              <Button size="sm" onClick={() => onTest(row.id, nodeId)}>
                {en ? 'Review' : 'İncele'}
              </Button>
            )}
            {onInsert && manage && (
              <Button size="sm" onClick={() => setSubjectId(row.id)}>
                {t('tbl.manageLinks')}
              </Button>
            )}
            {onInsert && cite && (
              <Button size="sm" onClick={() => onInsert(requirementReference(row))}>
                {en ? 'Insert citation' : 'Atıf ekle'}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {matches.length === 0 && <p>{en ? 'No matching records.' : 'Eşleşen kayıt yok.'}</p>}
      {matches.length > 50 && (
        <p>
          {en
            ? 'Showing the first 50. Refine your search.'
            : 'İlk 50 kayıt gösteriliyor. Aramayı daraltın.'}
        </p>
      )}
    </Modal>
  )
}

export default function SectionResources({
  section,
  projectId,
  doc,
  nodes,
  onClose,
  onInsert,
  onTest,
  onOpen,
}) {
  const { lang } = useLang()
  const en = lang === 'en'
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
      title={
        tree
          ? en
            ? 'Project product tree'
            : 'Proje ürün ağacı'
          : en
            ? 'Linked documents'
            : 'Bağlı dokümanlar'
      }
    >
      <div className="text-[13px] text-ui-text">
        {tree ? (
          <ProductTree doc={doc} onInsert={onInsert} />
        ) : (
          <References projectId={projectId} doc={doc} onOpen={onOpen} />
        )}
      </div>
    </Modal>
  )
}
