import { useMemo, useEffect } from 'react'
import Modal from '../common/Modal.jsx'
import LinkAddForm from './LinkAddForm.jsx'
import useUnlinkLink from './useUnlinkLink.jsx'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { LINK_TYPE } from '../../utils/constants.js'
import useDataModel from '../../hooks/useDataModel.js'
import { buildLinkOptions } from '../../utils/linkOptions.js'
import useCheckedLinkPairs from './useCheckedLinkPairs.js'
import useOutcomeSignal from '../ui/useOutcomeSignal.js'
import { IconUnlink } from '../common/Icons.jsx'
import { TestVerificationBadge } from '../common/Badge.jsx'
import { getDisplayLabel } from '../../utils/format.js'

/** Yan panelde (modal DEĞİL) satır içi gömüldüğünde kullanılan çerçeve. */
function InlineShell({ children }) {
  return (
    <div data-testid="link-manager-inline" className="min-w-0">
      {children}
    </div>
  )
}

export default function LinkManager({
  open,
  onClose,
  subject,
  subjectKind,
  inline = false,
  // Önceden seçili bağ türü (ör. panelde "Üst bağı yok" rozetinden: 'satisfies-up').
  initialKind = '',
}) {
  const { requirements, testCases, glossary, links, link, unlink, projectId } = useApp()
  const { t, lang } = useLang()
  const outcome = useOutcomeSignal()
  const { model } = useDataModel()
  const { canUnlink, requestUnlink, dialogs, reset } = useUnlinkLink()

  useEffect(() => {
    if (open) reset()
  }, [open, subject, reset])

  const subjectId = subject?.id
  const { current, access, retry } = useCheckedLinkPairs({
    open,
    projectId,
    subjectId,
    model,
    links,
    rows: [...requirements, ...testCases, ...glossary],
  })

  // id -> nesne haritalari
  const reqById = useMemo(
    () => Object.fromEntries(requirements.map((r) => [r.id, r])),
    [requirements],
  )
  const testById = useMemo(
    () => Object.fromEntries(testCases.map((tc) => [tc.id, tc])),
    [testCases],
  )
  const gloById = useMemo(() => Object.fromEntries(glossary.map((g) => [g.id, g])), [glossary])

  const initiationOptions = useMemo(
    () =>
      buildLinkOptions({
        model,
        subject,
        subjectKind,
        requirements,
        testCases,
        glossary,
        links,
        t,
        lang,
        pairs: current?.pairs,
      }),
    [subject, subjectKind, requirements, testCases, glossary, links, t, lang, model, current],
  )

  // Mevcut baglari topla (gosterim).
  const existingSections = useMemo(() => {
    if (!subject) return []
    const secs = []
    if (subjectKind === 'requirement') {
      const satisfiesUp = links
        .filter((l) => l.type === LINK_TYPE.SATISFIES && l.toId === subject.id)
        .map((l) => ({ l, node: reqById[l.fromId] }))
        .filter((x) => x.node)
      const satisfiedByDown = links
        .filter((l) => l.type === LINK_TYPE.SATISFIES && l.fromId === subject.id)
        .map((l) => ({ l, node: reqById[l.toId] }))
        .filter((x) => x.node)
      const verifiedBy = links
        .filter((l) => l.type === LINK_TYPE.VERIFIES && l.fromId === subject.id)
        .map((l) => ({ l, node: testById[l.toId] }))
        .filter((x) => x.node)
      const assigned = links
        .filter((l) => l.type === LINK_TYPE.ASSIGNED_TO && l.fromId === subject.id)
        .map((l) => ({ l, node: gloById[l.toId] }))
        .filter((x) => x.node)
      if (satisfiesUp.length || model.treeParentTypes(subject.type, { active: false }).length)
        secs.push({ title: t('link.sec.satisfiesUp'), items: satisfiesUp, showStatus: false })
      secs.push({ title: t('link.sec.satisfiedBy'), items: satisfiedByDown, showStatus: false })
      secs.push({ title: t('link.sec.verifiedBy'), items: verifiedBy, showStatus: true })
      secs.push({ title: t('link.sec.assignedGlossary'), items: assigned, showStatus: false })
    } else if (subjectKind === 'test') {
      const verifies = links
        .filter((l) => l.type === LINK_TYPE.VERIFIES && l.toId === subject.id)
        .map((l) => ({ l, node: reqById[l.fromId] }))
        .filter((x) => x.node)
      secs.push({ title: t('link.sec.verifies'), items: verifies, showStatus: false })
    } else if (subjectKind === 'glossary') {
      const assignedTo = links
        .filter((l) => l.type === LINK_TYPE.ASSIGNED_TO && l.toId === subject.id)
        .map((l) => ({ l, node: reqById[l.fromId] }))
        .filter((x) => x.node)
      secs.push({ title: t('link.sec.assignedTo'), items: assignedTo, showStatus: false })
    }
    // Ozel bag tipleri (1b): kayittan cikan ve kayda gelen baglar ayri bolumlerde, bag tipinin ileri/geri adiyla.
    if (subjectKind === 'requirement' || subjectKind === 'test') {
      const any = (id) => reqById[id] || testById[id]
      // Iki yonu ayni adi tasiyan bag tipi (ör. "çelişir") tek bolumde toplanir.
      const byTitle = new Map()
      for (const lt of model.linkTypes) {
        if (lt.isSystem) continue
        for (const role of ['from', 'to']) {
          const items = links
            .filter(
              (l) => l.type === lt.key && (role === 'from' ? l.fromId : l.toId) === subject.id,
            )
            .map((l) => ({ l, node: any(role === 'from' ? l.toId : l.fromId) }))
            .filter((x) => x.node)
          if (!items.length) continue
          const title = model.linkName(lt.key, role === 'from' ? 'forward' : 'backward', lang)
          const same = byTitle.get(title)
          if (same) same.items.push(...items)
          else {
            const sec = { title, items, showStatus: false }
            byTitle.set(title, sec)
            secs.push(sec)
          }
        }
      }
    }
    return secs
  }, [subject, subjectKind, links, reqById, testById, gloById, t, model, lang])

  if (!subject) return null

  const addForm = (
    <>
      {current?.error ? (
        <div role="alert" className="text-sm text-ui-err">
          {t('linkadd.checkFailed')}{' '}
          <button type="button" className="btn-secondary" onClick={retry}>
            {t('linkadd.retry')}
          </button>
        </div>
      ) : !current && projectId && open ? (
        <p role="status">{t('app.loading')}</p>
      ) : null}
      <LinkAddForm
        key={`${projectId}:${subject.id}:${initialKind}:${access}`}
        initialTypeKey={initialKind}
        outcome={outcome}
        onUnlink={unlink}
        pending={Boolean(projectId && (!current || current.error))}
        options={initiationOptions}
        subject={subject}
        subjectKind={subjectKind}
        model={model}
        requirements={requirements}
        testCases={testCases}
        glossary={glossary}
        projectId={projectId}
        onLink={link}
      />
    </>
  )
  if (inline) return open ? <InlineShell>{addForm}</InlineShell> : null

  const subjectLabel = subject.text_id
    ? `${subject.text_id} · ${getDisplayLabel(subject).text}`
    : getDisplayLabel(subject).text

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('link.title')}
      subtitle={subjectLabel}
      maxWidth="max-w-3xl"
      footer={
        <button onClick={onClose} className="btn-secondary">
          {t('link.close')}
        </button>
      }
    >
      <div className="min-w-0 space-y-6">
        {addForm}

        {/* Mevcut baglar */}
        <div className="grid grid-cols-1 gap-5">
          {existingSections.map((sec, i) => (
            <div key={i} className="min-w-0">
              <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                {sec.title} <span className="text-ui-text-3">({sec.items.length})</span>
              </h4>
              {sec.items.length === 0 ? (
                <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-ui-text-3 dark:bg-slate-800/50">
                  —
                </p>
              ) : (
                <ul className="min-w-0 space-y-1.5">
                  {sec.items.map(({ l, node }) => (
                    <li
                      key={l.id}
                      className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800/60"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <span className="shrink-0 font-mono text-xs font-bold text-brand-600 dark:text-brand-400">
                          {node.text_id}
                        </span>
                        <span className="min-w-0 flex-1 [overflow-wrap:anywhere] text-sm text-slate-700 dark:text-slate-200">
                          {getDisplayLabel(node).text}
                        </span>
                        {sec.showStatus && node.status && <TestVerificationBadge tc={node} t={t} />}
                      </div>
                      {canUnlink(l) && (
                        <button
                          onClick={() => requestUnlink(l)}
                          className="btn-ghost shrink-0 !px-2 !py-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          title={t('link.unlinkTitle')}
                          aria-label={t('link.unlinkTitle')}
                        >
                          <IconUnlink size={16} />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      </div>
      {dialogs}
    </Modal>
  )
}
