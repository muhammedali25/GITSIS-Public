// ============================================================================
//  ProductTreePanel.jsx — Seçili ürün kaleminin sağ yan paneli. Ad, açıklama ve stok no yerinde
//  düzenlenir (tıkla · Enter kaydeder · Esc vazgeçer); belgeler, alt kalemler ve gereksinim sayısı
//  aynı yerde. Yazma yetkisi yoksa yalnız okunur.
// ============================================================================
import { useEffect, useRef, useState } from 'react'
import { sure } from '../../utils/motionTempo.js'
import { Link, useMatch } from 'react-router-dom'
import { useLang } from '../../context/LanguageContext.jsx'
import { DocStatusBadge } from '../../components/spec/specBadges.jsx'
import {
  Badge,
  Button,
  EmptyState,
  IconButton,
  Menu,
  VocabBadge,
} from '../../components/ui/index.js'
import SidePanel from '../../components/ui/SidePanel.jsx'
import { IconMore, IconPlus, IconUnlink } from '../../components/common/Icons.jsx'
import { emitNotice } from '../../utils/notify.js'
import { errorText } from '../../utils/errors.js'
import { projectPath, specDocumentPath } from '../../utils/routes.js'
import ProductItemDialog from './ProductItemDialog.jsx'
import { statusKey } from './ProductTreeNode.jsx'
import { DOCUMENT_MIME, MAX_TREE_DEPTH, hasDocumentDrag, quiet } from './listMoves.js'
import '../../styles/motion-product-tree-panel.css'
import OutcomeIcon from '../../components/ui/OutcomeIcon.jsx'

// Yerinde düzenleme: tıkla → alan; Enter kaydeder, Esc vazgeçer; kaydederken kilitli; hata satır içi.
function InlineField({
  value,
  canEdit,
  onSave,
  label,
  placeholder,
  emptyText = '',
  multiline = false,
  mono = false,
  required = false,
  maxLength,
  displayClass = '',
  testId,
}) {
  const { t } = useLang()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const skipBlur = useRef(false)
  const ref = useRef(null)

  useEffect(() => {
    if (editing) {
      ref.current?.focus()
      ref.current?.select?.()
    }
  }, [editing])

  const start = () => {
    if (!canEdit) return
    skipBlur.current = false
    setDraft(value || '')
    setError('')
    setEditing(true)
  }
  const cancel = () => {
    skipBlur.current = true
    setEditing(false)
    setError('')
  }
  const commit = async () => {
    if (busy) return
    const next = draft.trim()
    if (next === (value || '')) {
      setEditing(false)
      return
    }
    if (required && !next) {
      setError(t('ptp.err.nameRequired'))
      return
    }
    setBusy(true)
    setError('')
    try {
      await onSave(next)
      setEditing(false)
    } catch (err) {
      setError(errorText(err, t, t('form.saveError')))
    } finally {
      setBusy(false)
    }
  }

  const shown = value || ''
  if (!editing) {
    const text = shown || (canEdit ? placeholder : emptyText)
    const cls = `${mono ? 'font-mono tabular-nums' : ''} ${shown ? '' : 'text-ui-text-3'} ${displayClass}`
    if (!canEdit) return text ? <span className={cls}>{text}</span> : null
    return (
      <button
        type="button"
        onClick={start}
        title={t('ptp.f.edit')}
        aria-label={`${label}: ${shown || placeholder}`}
        data-testid={testId}
        className={`ui-focus -mx-1 max-w-full rounded px-1 text-left hover:bg-ui-surface-3 ${cls}`}
      >
        {text}
      </button>
    )
  }

  const common = {
    ref,
    value: draft,
    disabled: busy,
    maxLength,
    'aria-label': label,
    'aria-invalid': error ? true : undefined,
    'aria-busy': busy || undefined,
    'data-testid': testId ? `${testId}-input` : undefined,
    onChange: (e) => setDraft(e.target.value),
    onBlur: () => {
      if (skipBlur.current) {
        skipBlur.current = false
        return
      }
      commit()
    },
    onKeyDown: (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        cancel()
      } else if (e.key === 'Enter' && !(multiline && e.shiftKey)) {
        e.preventDefault()
        commit()
      }
    },
    className: `ui-focus w-full rounded-md border bg-ui-surface px-2 py-1 text-[13px] text-ui-text disabled:opacity-60 ${
      error ? 'border-ui-err' : 'border-ui-field'
    } ${mono ? 'font-mono' : ''}`,
  }
  return (
    <span className="block min-w-0 basis-full">
      {multiline ? <textarea rows={3} {...common} /> : <input type="text" {...common} />}
      {busy && <span className="mt-0.5 block text-xs text-ui-text-3">{t('form.saving')}</span>}
      {error && (
        <span role="alert" className="mt-0.5 block text-xs font-medium text-ui-err">
          {error}
        </span>
      )}
    </span>
  )
}

function SectionHead({ title, count, action }) {
  return (
    <div className="mb-1.5 flex min-h-[26px] items-center gap-2">
      <h3 className="text-xs font-semibold text-ui-text-2">{title}</h3>
      {count != null && (
        <span className="text-xs tabular-nums text-ui-text-3" aria-hidden="true">
          {count}
        </span>
      )}
      <span className="ml-auto">{action}</span>
    </div>
  )
}

function LinkedDocumentStatus({ status }) {
  const key = statusKey(status)
  return ['draft', 'in_review', 'approved', 'obsolete'].includes(key) ? (
    <DocStatusBadge status={key} />
  ) : (
    <VocabBadge family="lifecycle" value={status} />
  )
}

function ItemPanel({
  tree,
  item,
  onSelect,
  onClose,
  onRequestDelete,
  onRequestLinkDocs,
  onRequestLinkRequirements,
}) {
  const { t } = useLang()
  const match = useMatch({ path: '/p/:projectId', end: false })
  const projectId = match?.params?.projectId || null
  const [adding, setAdding] = useState(false)
  const [over, setOver] = useState(false)
  const [popId, setPopId] = useState(null)
  const canEdit = Boolean(tree.canEdit)

  useEffect(() => {
    if (!popId) return undefined
    const timer = setTimeout(() => setPopId(null), sure(700))
    return () => clearTimeout(timer)
  }, [popId])

  const depth = tree.depthOf(item.id)
  const path = (tree.pathOf(item.id) || []).filter((p) => p.id !== item.id)
  const docIds = tree.docIdsOf(item.id) || []
  const docById = new Map((tree.documents || []).map((d) => [d.id, d]))
  const docs = docIds.map((id) => docById.get(id)).filter(Boolean)
  const kids = tree.childrenOf(item.id) || []

  const saveField = (field) => (value) => tree.update(item.id, { [field]: value }, { inline: true })

  // Bağ kalkınca bildirim çıkar (geri almak için araç çubuğundaki "Geri al"); başarısızsa hata bildirimi.
  const unlink = (doc) => {
    Promise.resolve(tree.unlinkDocument(item.id, doc.id)).then(
      (ok) => {
        if (ok !== false) emitNotice('ptp.docs.unlinked', 'info', { code: doc.code })
      },
      () => {},
    )
  }
  const onDragOver = (e) => {
    if (!canEdit || !hasDocumentDrag(e)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'link'
    setOver(true)
  }
  const onDrop = (e) => {
    if (!canEdit || !hasDocumentDrag(e)) return
    e.preventDefault()
    setOver(false)
    const id = e.dataTransfer.getData(DOCUMENT_MIME)
    if (!id || docIds.includes(id)) return
    setPopId(id)
    quiet(tree.linkDocuments(item.id, [id]))
  }

  const eyebrow = (
    <>
      <InlineField
        value={item.partNo}
        canEdit={canEdit}
        onSave={saveField('partNo')}
        label={t('ptp.f.stockNo')}
        placeholder={t('ptp.f.stockNoAdd')}
        mono
        displayClass="text-xs"
        testId="ptp-stockno"
      />
      <Badge tone="info" data-testid="ptp-level">
        {tree.levelName(depth)}
      </Badge>
    </>
  )
  const title = (
    <InlineField
      value={item.name}
      canEdit={canEdit}
      onSave={saveField('name')}
      label={t('ptp.f.name')}
      placeholder={t('ptp.f.name')}
      required
      maxLength={200}
      testId="ptp-name"
    />
  )

  return (
    <SidePanel
      title={title}
      eyebrow={eyebrow}
      onClose={onClose}
      closeLabel={t('ptp.p.close')}
      testId="ptp-panel"
      actions={
        canEdit ? (
          <Menu
            label={t('ptp.p.more')}
            trigger={<IconMore size={14} />}
            items={[
              {
                key: 'delete',
                label: t('ptp.delete'),
                danger: true,
                onSelect: () => onRequestDelete?.(item.id),
              },
            ]}
            buttonProps={{ 'data-testid': 'ptp-more' }}
          />
        ) : null
      }
    >
      <div className="ptp-fade-in">
        {path.length > 0 && (
          <nav aria-label={t('ptp.p.path')} className="px-3 pt-2.5">
            <ol className="flex flex-wrap items-center gap-x-1 text-xs text-ui-text-3">
              {path.map((p, i) => (
                <li key={p.id} className="flex items-center gap-1">
                  {i > 0 && <span aria-hidden="true">›</span>}
                  <button
                    type="button"
                    onClick={() => onSelect?.(p.id)}
                    className="ui-focus max-w-[10rem] truncate rounded hover:text-ui-text hover:underline"
                  >
                    {p.name}
                  </button>
                </li>
              ))}
            </ol>
          </nav>
        )}

        <div className="px-3 py-2.5">
          <InlineField
            value={item.description}
            canEdit={canEdit}
            onSave={saveField('description')}
            label={t('ptp.f.description')}
            placeholder={t('ptp.f.descAdd')}
            emptyText={t('ptp.f.noDesc')}
            multiline
            maxLength={2000}
            displayClass="whitespace-pre-wrap text-[13px] text-ui-text-2"
            testId="ptp-desc"
          />
          {tree.canConfigureSystemInfo && projectId && !item.id.startsWith('tmp-') && (
            <Link
              className="ui-focus mt-2 flex min-h-6 w-fit items-center rounded text-xs font-semibold text-ui-accent-soft-fg hover:underline"
              to={
                projectPath(projectId, 'project-settings') +
                '?tab=general&section=system-info&componentId=' +
                encodeURIComponent(item.id)
              }
            >
              {t('ptp.f.generalDescription')}
            </Link>
          )}
        </div>

        <section
          aria-label={t('ptp.sec.docs')}
          data-testid="ptp-docs"
          data-active={over || undefined}
          onDragOver={onDragOver}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setOver(false)
          }}
          onDrop={onDrop}
          className="ptp-drop-zone border-t border-ui-line px-3 py-2.5"
        >
          <SectionHead
            title={t('ptp.sec.docs')}
            count={docs.length}
            action={
              canEdit && (
                <Button size="sm" variant="ghost" onClick={() => onRequestLinkDocs?.(item.id)}>
                  <OutcomeIcon key={item.id} an="bag" state={docIds.length > 0} size={14} />
                  {t('ptp.docs.link')}
                </Button>
              )
            }
          />
          {docs.length === 0 ? (
            <p className="py-1 text-xs text-ui-text-3">{t('ptp.docs.none')}</p>
          ) : (
            <ul className="-mx-1 space-y-0.5">
              {docs.map((d) => (
                <li
                  key={d.id}
                  className={`flex items-center gap-1.5 rounded-md py-0.5 hover:bg-ui-surface-2 ${
                    popId === d.id ? 'ptp-chip-pop' : ''
                  }`}
                >
                  <Link
                    to={specDocumentPath(projectId, d.id)}
                    className="ui-focus flex min-w-0 flex-1 items-center gap-2 rounded px-1 py-0.5 text-[13px]"
                  >
                    <span className="min-w-10 shrink-0 font-mono text-xs text-ui-text-2">
                      {d.code}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-ui-text">{d.title}</span>
                    {d.status && <LinkedDocumentStatus status={d.status} />}
                  </Link>
                  {canEdit && (
                    <IconButton
                      label={t('ptp.docs.unlinkAria', { code: d.code })}
                      size="sm"
                      onClick={() => unlink(d)}
                    >
                      <IconUnlink size={14} />
                    </IconButton>
                  )}
                </li>
              ))}
            </ul>
          )}
          {over && (
            <span className="sr-only" role="status">
              {t('ptp.docs.drop')}
            </span>
          )}
        </section>

        <section aria-label={t('ptp.sec.children')} className="border-t border-ui-line px-3 py-2.5">
          <SectionHead
            title={t('ptp.sec.children')}
            count={kids.length}
            action={
              canEdit && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setAdding(true)}
                  disabled={depth >= MAX_TREE_DEPTH}
                  title={depth >= MAX_TREE_DEPTH ? t('ptp.kids.depthLimit') : undefined}
                >
                  <IconPlus size={14} />
                  {t('ptp.kids.add')}
                </Button>
              )
            }
          />
          {kids.length === 0 ? (
            <p className="py-1 text-xs text-ui-text-3">{t('ptp.kids.none')}</p>
          ) : (
            <ul className="-mx-1 space-y-0.5">
              {kids.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => onSelect?.(c.id)}
                    className="ui-focus flex w-full items-center gap-2 rounded-md px-1 py-0.5 text-left text-[13px] hover:bg-ui-surface-2"
                  >
                    {c.partNo && (
                      <span className="shrink-0 font-mono text-xs text-ui-text-2">{c.partNo}</span>
                    )}
                    <span className="min-w-0 flex-1 truncate text-ui-text">{c.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-label={t('ptp.sec.reqs')} className="border-t border-ui-line px-3 py-2.5">
          <SectionHead
            title={t('ptp.sec.reqs')}
            action={
              canEdit &&
              onRequestLinkRequirements && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => onRequestLinkRequirements(item.id)}
                >
                  <OutcomeIcon
                    key={item.id}
                    an="bag"
                    state={(item.requirementCount ?? 0) > 0}
                    size={14}
                  />
                  {t('ptp.reqs.link')}
                </Button>
              )
            }
          />
          <p className="text-[13px] tabular-nums text-ui-text-2" data-testid="ptp-reqcount">
            {t('ptp.reqs.count', { n: item.requirementCount ?? 0 })}
          </p>
        </section>
      </div>
      <ProductItemDialog
        tree={tree}
        open={adding}
        mode="create"
        parentId={item.id}
        onClose={() => setAdding(false)}
      />
    </SidePanel>
  )
}

export default function ProductTreePanel({
  tree,
  selectedId,
  onSelect,
  onClose,
  onRequestDelete,
  onRequestLinkDocs,
  onRequestLinkRequirements,
}) {
  const { t } = useLang()
  const item = selectedId ? tree.byId?.get(selectedId) : null
  if (!item)
    return (
      <div data-testid="ptp-panel-empty" className="flex flex-1 items-center justify-center">
        <EmptyState title={t('ptp.p.none')} illustration="box" />
      </div>
    )
  return (
    <ItemPanel
      key={item.id}
      tree={tree}
      item={item}
      onSelect={onSelect}
      onClose={onClose}
      onRequestDelete={onRequestDelete}
      onRequestLinkDocs={onRequestLinkDocs}
      onRequestLinkRequirements={onRequestLinkRequirements}
    />
  )
}
