// ============================================================================
//  TriageStep.jsx — Önizleme adımı. Açılışta içerik sayfa gibi okunur (TriagePreview.jsx). Ayrıntılı
//  görünümde aday tablosu, kararlar, süzgeçler, yan yana kaynak önizleme ve klavye vardır. Kararlar
//  otomatik kaydedilir (opsQueue.js).
//
//  Klavye (tablo odaktayken): j/k satır · 1–5 karar (Gereksinim / Bilgi / Başlık / Reddet /
//  Kararsız) · 0 kararı temizle · x / Boşluk seç · m sonrakiyle birleştir · s imleçten böl · e / Enter
//  düzenle · / süzgeç · Esc seçimi temizle.
// ============================================================================
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Badge, Button } from '../../ui/index.js'
import StatusText from '../../ui/StatusText.jsx'
import { useLang } from '../../../context/LanguageContext.jsx'
import { getDocumentText } from '../../../services/dataService.js'
import { importError } from './importError.js'
import {
  DECISIONS,
  DECISION_BY_NUM,
  filterCandidates,
  groupByHeading,
  requestRef,
  ruleLabel,
  decidedTally,
} from '../chainUtils.js'
import { ErrorBanner } from '../ChainUi.jsx'
import { ConfirmModal } from '../../common/ConfirmModal.jsx'
import Modal from '../../common/Modal.jsx'
import OcrWarnings, { warningPages } from './OcrWarnings.jsx'
import { matchesContent, mergeNeighbour, risksRichLoss } from './triageActions.js'
import CandidateEditor from './CandidateEditor.jsx'
import RevisionSummary, { DiffBadges, DiffBody, diffLabelKey } from './RevisionDiff.jsx'
import { DIFF_STATES } from '../../../utils/templateUtils.js'
import FocusItemCard from '../../review/FocusItemCard.jsx'
import { dialogIsOpen, isTypingTarget } from '../../shell/shortcuts.js'
import SourcePreview from './SourcePreview.jsx'
import RichIngestionNotice from './RichIngestionNotice.jsx'
import WorkbookLossNotice from '../../importHub/WorkbookLossNotice.jsx'
import WordImportChoice, { wordFormatWarning } from './WordImportChoice.jsx'
import { inverseEdit, useTriage } from './useTriage.js'
import TestRevisionPreview from './TestRevisionPreview.jsx'
import FrontMatterNotice, { FrontKind } from './FrontMatterNotice.jsx'
import RichConflict, { RichPreview } from './RichConflict.jsx'
import TriagePreview from './TriagePreview.jsx'
import { formatPercent } from '../../../utils/percent.js'
import { ConfidenceBar, ContentBadge } from '../../approval/ApprovalVisuals.jsx'
import { windowTitle } from '../../../utils/uiHeading.js'

export { RichPreview }

const STEP = 150
// Görünüm seçimi oturum boyunca öneriye özel hatırlanır. Depo kapalıysa açılış görünümü gelir.
const viewKey = (id) => `gitsis.ingestion.view.${id}`
function readView(id) {
  try {
    return sessionStorage.getItem(viewKey(id)) === 'detail' ? 'detail' : 'preview'
  } catch {
    return 'preview'
  }
}
function writeView(id, view) {
  try {
    sessionStorage.setItem(viewKey(id), view)
  } catch {
    // Hatırlanmaması aktarımı etkilemez.
  }
}
const DEC_TONE_BORDER = {
  requirement: 'border-l-ui-accent',
  information: 'border-l-ui-info',
  heading: 'border-l-ui-violet',
  reject: 'border-l-ui-err',
  clause: 'border-l-ui-warn',
}
const CLASS_TONE = { requirement: 'accent', information: 'info', heading: 'violet' }

function DecisionControl({ cand, onDecide, disabled, t }) {
  return (
    <select
      value={cand.decision || ''}
      disabled={disabled}
      aria-label={t('chain.ing.col.decision')}
      data-testid="decision-select"
      onChange={(e) => onDecide(cand.id, e.target.value || null)}
      className="ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2 text-[12px] font-semibold text-ui-text"
    >
      <option value="">{t('ing.dec.none')}</option>
      {DECISIONS.map((d) => (
        <option key={d.key} value={d.key}>
          {t(d.labelKey)}
        </option>
      ))}
    </select>
  )
}

/** Kurumun kendi kuralında ham ad yalnız ipucunda durur. */
const ruleText = (rule, t) =>
  String(rule || '').startsWith('user:') ? t('chain.rule.custom') : ruleLabel(rule, t)

/** 2.2: tablo sütunlarından yakalanan değerler (ör. "Doğrulanacağı Faz: Kabul Testi"). */
export function CapturedAttrs({ cand, t }) {
  const entries = Object.entries(cand.attributes || {}).filter(
    ([, v]) => v !== null && v !== undefined && String(v).trim(),
  )
  if (!entries.length) return null
  const labels = cand.attributeLabels || {}
  return (
    <dl
      data-testid="captured-attrs"
      aria-label={t('chain.ing.capturedAttrs')}
      className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-ui-text-2"
    >
      {entries.map(([k, v]) => (
        <div key={k} className="flex gap-1">
          <dt className="font-semibold">{labels[k] || k}:</dt>
          <dd className="[overflow-wrap:anywhere]">{String(v)}</dd>
        </div>
      ))}
    </dl>
  )
}

const Row = memo(function Row({
  cand,
  isCursor,
  disabled,
  selected,
  revision,
  onCursor,
  onToggle,
  onDecide,
  onEditStart,
  onRich,
  projectId,
  images,
  t,
}) {
  const decided = cand.decision
  return (
    <>
      <tr
        id={`cand-${cand.id}`}
        data-cand={cand.id}
        data-decision={decided || ''}
        data-cursor={isCursor ? 'true' : undefined}
        aria-selected={selected}
        onClick={(e) => {
          onCursor(cand.id)
          const control = e.target.closest('button, label, input, select')
          if (!control) e.currentTarget.closest('table')?.focus({ preventScroll: true })
          if ((e.ctrlKey || e.metaKey || e.shiftKey) && !control) onToggle(cand.id, e.shiftKey)
        }}
        className={`scroll-mt-12 border-b border-ui-line border-l-[3px] break-words align-top ${
          decided ? DEC_TONE_BORDER[decided] : 'border-l-transparent'
        } ${selected ? 'bg-ui-accent-soft' : decided === 'reject' ? 'bg-ui-surface-2 opacity-70' : ''} ${
          isCursor ? 'outline outline-2 -outline-offset-2 outline-ui-focus' : ''
        }`}
      >
        <td className="w-7 px-1.5 py-1.5">
          <label className="ui-check-hit" onClick={(e) => e.stopPropagation()}>
            <input
              type="checkbox"
              checked={selected}
              aria-label={t('chain.ing.selectRow', { n: cand.clauseNo || cand.seq })}
              onChange={() => {}}
              onClick={(e) => {
                e.stopPropagation()
                onToggle(cand.id, e.shiftKey)
              }}
              className="ui-focus h-3.5 w-3.5"
            />
          </label>
        </td>
        <td className="w-20 px-1.5 py-1.5 font-mono text-[12px] text-ui-text-2">
          {cand.fullClauseNo || cand.clauseNo || '—'}
        </td>
        <td className="w-9 px-1 py-1.5 text-center text-[12px] text-ui-text-3">
          {cand.page ?? ''}
        </td>
        <td className="min-w-[24rem] px-1.5 py-1.5">
          {cand.frontKind && <FrontKind kind={cand.frontKind} />}
          {cand.rich?.state === 'ready' && cand.rich.preview?.length ? (
            <div
              className="text-[13px] leading-snug text-ui-text"
              onDoubleClick={() => onEditStart(cand.id, 'edit')}
            >
              <RichPreview cand={cand} t={t} />
            </div>
          ) : (
            <p
              className={`text-[13px] leading-snug text-ui-text ${
                cand.classification === 'heading' ? 'font-semibold' : ''
              }`}
              onDoubleClick={() => onEditStart(cand.id, 'edit')}
            >
              {cand.text}
            </p>
          )}
          {(cand.decision || cand.classification) === 'heading' && (
            <span className="text-xs font-semibold text-ui-violet">
              {t('importUx.level')} {cand.level || 1}
            </span>
          )}
          {cand.wordCell?.unmapped > 0 && (
            <p className="text-xs text-ui-warn">{t('importUx.unmapped', cand.wordCell)}</p>
          )}
          <CapturedAttrs cand={cand} t={t} />
          {cand.originalText !== undefined && (
            <span className="text-[11px] text-ui-text-3">{t('chain.ing.edited')}</span>
          )}
          {cand.rich && (
            <p className="mt-1 text-[11px] text-ui-text-2">
              {cand.rich.state === 'ready'
                ? t('chain.ing.rich.ready', { tables: cand.rich.tables, images: cand.rich.images })
                : t('chain.ing.rich.rowPartial')}
            </p>
          )}
          {revision && cand.diff && <DiffBody cand={cand} />}
          {revision && cand.diff?.rich && (
            <RichConflict
              cand={cand}
              projectId={projectId}
              images={images}
              disabled={disabled}
              onChoose={onRich}
            />
          )}
        </td>
        <td className="w-[150px] px-1.5 py-1.5">
          <div className="flex flex-wrap items-center gap-1">
            <Badge tone={CLASS_TONE[cand.classification] || 'neutral'}>
              {t(`chain.ing.dec.${cand.classification}`)}
            </Badge>
            <span
              className="shrink-0 whitespace-nowrap text-[11px] font-semibold tabular-nums text-ui-text-2"
              title={t('chain.ing.confidence')}
            >
              {formatPercent(Math.round((cand.confidence || 0) * 100))}
            </span>
            <ConfidenceBar value={cand.confidence} />
            <ContentBadge tables={cand.rich?.tables} images={cand.rich?.images} />
          </div>
          <span className="mt-0.5 block text-[11px] leading-tight text-ui-text-3" title={cand.rule}>
            {ruleText(cand.rule, t)}
          </span>
        </td>
        <td className="w-[150px] px-1.5 py-1.5">
          <DecisionControl cand={cand} onDecide={onDecide} disabled={disabled} t={t} />
        </td>
        {revision && (
          <td className="w-[96px] px-1.5 py-1.5">
            <DiffBadges cand={cand} />
          </td>
        )}
      </tr>
    </>
  )
})

export default function TriageStep(props) {
  return props.proposal.summary?.testImport ||
    (props.proposal.summary?.testRevision && props.proposal.previousDocumentId) ? (
    <TestRevisionPreview {...props} />
  ) : (
    <DocumentTriage {...props} />
  )
}

function DocumentTriage({
  projectId,
  proposal,
  onBack,
  onNext,
  delay,
  actorId,
  wordImport,
  initialPurpose,
  reviewOnly = false,
}) {
  const { t, lang } = useLang()
  const triage = useTriage(projectId, proposal, { delay, actorId })
  const { candidates, summary, saveStatus, saveError, reloading } = triage
  const savePaused = saveStatus === 'error' || saveStatus === 'conflict'
  const revision = Boolean(proposal.previousDocumentId)
  const [view, setView] = useState(() => (reviewOnly ? 'detail' : readView(proposal.id)))
  const detail = view === 'detail'
  const showView = (next) => {
    writeView(proposal.id, next)
    setView(next)
  }

  // --- süzgeçler -------------------------------------------------------------
  const ocr = summary.ocr || summary.transfer?.source?.pdf
  const pages = useMemo(() => warningPages(ocr), [ocr])
  const [filters, setFilters] = useState({
    content: '',
    undecided: false,
    lowConf: '',
    cls: '',
    diff: reviewOnly ? 'review' : '',
    query: '',
  })
  const [minConf, setMinConf] = useState(0.8)
  const visible = useMemo(
    () =>
      filterCandidates(candidates, filters).filter((c) =>
        matchesContent(c, filters.content, pages),
      ),
    [candidates, filters, pages],
  )
  const groups = useMemo(() => groupByHeading(visible), [visible])
  // "Seçilen" sayılar kayıttan sonra sunucunun `decided` özetinden; "önerilen" `suggested`'dan (13 §14.4).
  const tally = useMemo(
    () => decidedTally(candidates, summary, saveStatus),
    [candidates, summary, saveStatus],
  )

  // --- imleç / seçim ------------------------------------------------------------
  const [cursorId, setCursorId] = useState(null)
  const report = summary.frontMatter || proposal.summary?.frontMatter
  const mainRows = useMemo(() => visible.filter((c) => !c.frontKind), [visible])
  const [selected, setSelected] = useState(
    () =>
      new Set(
        !revision &&
          proposal.version === 1 &&
          (Object.values(report?.counts || {}).some(Boolean) || candidates.some((c) => c.frontKind))
          ? mainRows.filter((c) => c.decision !== 'reject').map((c) => c.id)
          : [],
      ),
  )
  const lastToggle = useRef(null)
  const lastIdx = useRef(0)
  const idxOf = useMemo(() => new Map(visible.map((c, i) => [c.id, i])), [visible])
  let curIdx = cursorId != null ? idxOf.get(cursorId) : undefined
  if (curIdx === undefined && visible.length) curIdx = Math.min(lastIdx.current, visible.length - 1)
  const cursor = curIdx !== undefined && visible[curIdx] ? visible[curIdx] : null
  if (curIdx !== undefined) lastIdx.current = curIdx

  // --- kısmi çizim (büyük belgeler) ---------------------------------------------------
  const first = Math.floor((curIdx ?? 0) / STEP) * STEP
  const shown = useMemo(() => {
    let offset = 0
    const out = []
    for (const g of groups) {
      if (offset >= first + STEP) break
      if (offset + g.items.length > first) {
        const start = Math.max(0, first - offset)
        out.push({ ...g, shownItems: g.items.slice(start, first + STEP - offset) })
      }
      offset += g.items.length
    }
    return out
  }, [groups, first])
  const neighbour = mergeNeighbour(candidates, visible, curIdx)
  const selectedIds = useMemo(() => [...selected].filter((id) => idxOf.has(id)), [selected, idxOf])
  useEffect(() => {
    setSelected((cur) => (cur.size === selectedIds.length ? cur : new Set(selectedIds)))
  }, [selectedIds])

  // --- düzenleme / hata ---------------------------------------------------------------
  const [editing, setEditing] = useState(null) // { id, mode }
  const [consent, setConsent] = useState(null)
  const [rejection, setRejection] = useState(null)
  const [advancing, setAdvancing] = useState(false)
  const locked = reloading || advancing || triage.restructuring
  const [focusMode, setFocusMode] = useState(false)
  const [{ text: actionError, ref: actionRef }, setActionProblem] = useState({ text: '' })
  const setActionError = useCallback((text, ref = '') => setActionProblem({ text, ref }), [])
  const fail = (e) => setActionError(importError({ code: e?.code }, t), requestRef(e))
  const rootRef = useRef(null)
  const filterRef = useRef(null)
  const gridRef = useRef(null)
  const focusToggle = useRef(null)
  const focusCard = useRef(null)
  const focusHeading = useRef(null)

  useEffect(() => {
    if (detail) gridRef.current?.focus()
  }, [detail])

  useEffect(() => {
    const active = document.activeElement
    if (
      focusMode &&
      (active === document.body ||
        active === focusToggle.current ||
        focusCard.current?.contains(active))
    ) {
      focusHeading.current?.focus()
    }
  }, [focusMode, cursor?.id])

  // --- kaynak metin -----------------------------------------------------------------------
  const [srcRetry, setSrcRetry] = useState(0)
  const [src, setSrc] = useState({ text: '', loading: true, error: '' })
  useEffect(() => {
    let live = true
    if (!proposal.sourceDocumentId) {
      setSrc({ text: '', loading: false, error: '' })
      return undefined
    }
    setSrc({ text: '', loading: true, error: '' })
    getDocumentText(projectId, proposal.sourceDocumentId)
      .then((r) => live && setSrc({ text: r?.text || '', loading: false, error: '' }))
      .catch(
        (e) =>
          live && setSrc({ text: '', loading: false, error: importError({ code: e?.code }, t) }),
      )
    return () => {
      live = false
    }
  }, [projectId, proposal.sourceDocumentId, srcRetry, t])
  const [sourceTab, setSourceTab] = useState(false)
  const [width, setWidth] = useState(36)
  const [previewOpen, setPreviewOpen] = useState(false)

  // --- eylemler ---------------------------------------------------------------------------------
  const moveTo = useCallback(
    (i) => {
      const c = visible[Math.max(0, Math.min(visible.length - 1, i))]
      if (!c) return
      setCursorId(c.id)
      requestAnimationFrame?.(() =>
        document.getElementById(`cand-${c.id}`)?.scrollIntoView?.({ block: 'nearest' }),
      )
    },
    [visible],
  )

  const toggle = useCallback(
    (id, range = false) => {
      const anchor = lastToggle.current
      setSelected((cur) => {
        const next = new Set(cur)
        if (range && anchor && idxOf.has(anchor) && idxOf.has(id)) {
          const a = idxOf.get(anchor)
          const b = idxOf.get(id)
          const on = !cur.has(id)
          for (let i = Math.min(a, b); i <= Math.max(a, b); i++) {
            if (on) next.add(visible[i].id)
            else next.delete(visible[i].id)
          }
        } else if (next.has(id)) next.delete(id)
        else next.add(id)
        return next
      })
      lastToggle.current = id
    },
    [idxOf, visible],
  )

  const outside = selectedIds.filter((id) => {
    const i = idxOf.get(id)
    return i < first || i >= first + STEP
  }).length
  const decideMany = (ids, decision) => {
    if (locked || savePaused || !ids.length) return
    if (decision === 'reject' && outside) {
      setRejection({ ids, outside })
      return
    }
    if (ids.length === 1) triage.apply({ op: 'set', id: ids[0], decision })
    else triage.apply({ op: 'bulk', ids, decision })
  }
  const { apply } = triage
  const decideOne = useCallback(
    (id, decision) => {
      if (!locked && !savePaused) apply({ op: 'set', id, decision })
    },
    [apply, locked, savePaused],
  )
  const chooseRich = useCallback(
    (id, replaceRich) => {
      if (!locked && !savePaused) apply({ op: 'set', id, replaceRich })
    },
    [apply, locked, savePaused],
  )
  const saved = saveStatus === 'saved' && !reloading
  const { version, getVersion } = triage
  const images = useMemo(
    () => ({ projectId, proposalId: proposal.id, version, getVersion, saved }),
    [projectId, proposal.id, version, getVersion, saved],
  )
  const startEdit = useCallback(
    (id, mode) => {
      if (!locked && !savePaused) setEditing({ id, mode })
    },
    [locked, savePaused],
  )
  const cancelEdit = useCallback(() => {
    setEditing(null)
    gridRef.current?.focus()
  }, [])

  // Klavyedeki karar: seçim varsa seçime (toplu), yoksa imlecteki satıra; tek satırsa ilerle.
  const decideKey = (decision) => {
    if (savePaused) return
    if (selectedIds.length) return decideMany(selectedIds, decision)
    if (!cursor) return
    const i = curIdx
    decideMany([cursor.id], decision)
    if (decision !== null && i < visible.length - 1 && !filters.undecided) moveTo(i + 1)
  }

  const decideFocused = (decision) => {
    if (!cursor || locked || savePaused) return
    if (cursor.decision !== decision) decideOne(cursor.id, decision)
    if (decision !== null && curIdx < visible.length - 1) moveTo(curIdx + 1)
  }

  const toggleFocus = () => {
    if (editing) return
    setSourceTab(false)
    setFocusMode(!focusMode)
    if (focusMode) focusToggle.current?.focus()
  }

  const runStructural = async (op) => {
    setActionError('')
    try {
      await triage.structural(op)
    } catch (e) {
      fail(e)
    }
  }
  const doMerge = (id) => {
    if (locked || savePaused || cursor?.id !== id) return
    if (!neighbour) {
      setActionError(t('importUx.neighbour'))
      return
    }
    if ((cursor.text + ' ' + neighbour.text).trim().length > 20000) {
      setActionError(t('importUx.invalid'))
      return
    }
    const op = { op: 'merge', id }
    setConsent({ op, items: [cursor, neighbour] })
  }
  const doSplit = (id, at) => {
    if (locked || savePaused) return
    setConsent({ op: { op: 'split', id, at }, items: [cursor] })
  }

  const selectGroup = (items) => {
    const ids = items.map((c) => c.id)
    lastToggle.current = null
    setSelected((cur) => {
      const next = new Set(cur)
      const all = ids.every((id) => cur.has(id))
      for (const id of ids) {
        if (all) next.delete(id)
        else next.add(id)
      }
      return next
    })
  }

  const onKeyDown = (e) => {
    if (
      !detail ||
      locked ||
      editing ||
      consent ||
      rejection ||
      e.altKey ||
      e.nativeEvent.isComposing ||
      e.defaultPrevented ||
      dialogIsOpen() ||
      e.target === focusToggle.current
    )
      return
    if (e.ctrlKey || e.metaKey) {
      if (e.target !== gridRef.current || e.repeat) return
      const key = e.key.toLowerCase()
      if (key === 'z' || key === 'y') {
        e.preventDefault()
        triage.replay(key === 'y' || e.shiftKey ? 'redo' : 'undo')
      }
      return
    }
    if (focusMode) {
      if (
        !focusCard.current?.contains(e.target) ||
        e.defaultPrevented ||
        e.repeat ||
        isTypingTarget(e.target) ||
        dialogIsOpen()
      )
        return
      const key = e.key.toLowerCase()
      if (key === 'escape') toggleFocus()
      else if (key === 'j' || key === 'arrowright') moveTo((curIdx ?? -1) + 1)
      else if (key === 'k' || key === 'arrowleft') moveTo((curIdx ?? 1) - 1)
      else if (DECISION_BY_NUM[key]) decideFocused(DECISION_BY_NUM[key])
      else if (key === '0' && cursor?.decision) decideFocused(null)
      else return
      e.preventDefault()
      return
    }
    const tag = e.target?.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      if (e.key === 'Escape' && tag === 'INPUT' && e.target === filterRef.current) {
        gridRef.current?.focus()
      }
      return
    }
    if (e.target !== gridRef.current) return
    const k = e.key
    if (e.repeat && !['j', 'k', 'ArrowUp', 'ArrowDown'].includes(k)) return
    if (k === 'Home' || k === 'End') {
      e.preventDefault()
      moveTo(k === 'Home' ? 0 : visible.length - 1)
    } else if (k === 'j' || k === 'ArrowDown') {
      e.preventDefault()
      moveTo((curIdx ?? -1) + 1)
    } else if (k === 'k' || k === 'ArrowUp') {
      e.preventDefault()
      moveTo((curIdx ?? 1) - 1)
    } else if (DECISION_BY_NUM[k]) {
      e.preventDefault()
      decideKey(DECISION_BY_NUM[k])
    } else if (k === '0' || k === 'Backspace' || k === 'Delete') {
      e.preventDefault()
      decideKey(null)
    } else if (k === 'x' || k === ' ') {
      e.preventDefault()
      if (cursor) toggle(cursor.id, e.shiftKey)
    } else if (k === 'm' && !savePaused) {
      e.preventDefault()
      if (cursor) doMerge(cursor.id)
    } else if (k === 's' && !savePaused) {
      e.preventDefault()
      if (cursor) startEdit(cursor.id, 'split')
    } else if (k === 'e' || k === 'Enter') {
      e.preventDefault()
      if (cursor) startEdit(cursor.id, 'edit')
    } else if (k === '/') {
      e.preventDefault()
      filterRef.current?.focus()
    } else if (k === 'Escape') {
      setSelected(new Set())
    }
  }

  const saveEdit = (id, ops) => {
    if (locked || savePaused) return
    if (!inverseEdit(cursor, ops)) {
      setConsent({ op: { op: 'set', id, ...ops }, items: [cursor] })
      return
    }
    setEditing(null)
    gridRef.current?.focus()
    if (Object.keys(ops).length) triage.apply({ op: 'set', id, ...ops })
  }

  // --- yeniden okuma / devam -------------------------------------------------------------------------
  const reloadNow = async () => {
    setActionError('')
    try {
      await triage.reload()
    } catch (e) {
      fail(e)
    }
  }
  const retryNow = () => {
    setActionError('')
    return triage.retry()
  }
  const confirmChange = () => {
    if (!consent || locked || savePaused) return
    const { op } = consent
    setConsent(null)
    cancelEdit()
    if (op.op === 'set') apply(op)
    else runStructural(op)
  }

  const leaving = useRef(false)
  const leave = async (callback) => {
    if (leaving.current) return
    leaving.current = true
    setAdvancing(true)
    try {
      if (await triage.flush()) callback()
    } finally {
      leaving.current = false
      setAdvancing(false)
    }
  }
  const next = () => leave(() => onNext({ ...proposal, version: triage.getVersion() }))
  // Sade görünümde görülen neyse o aktarılır. Belirsiz ön bölümler ekranda metin olarak duruyordur.
  const nextAsShown = () => {
    if (locked || savePaused) return
    const ids = candidates
      .filter((c) => c.frontKind === 'uncertain' && !c.decision)
      .map((c) => c.id)
    if (ids.length) apply({ op: 'bulk', ids, decision: 'information' })
    leave(() => onNext({ ...proposal, version: triage.getVersion() }, { undecided: 'suggested' }))
  }
  const acceptable = useMemo(
    () => mainRows.filter((c) => !c.decision && c.confidence >= minConf),
    [mainRows, minConf],
  )
  const acceptVisible = () => {
    if (mainRows.length === candidates.length) {
      apply({ op: 'acceptSuggestions', minConfidence: minConf })
      return
    }
    const ops = []
    for (const decision of ['requirement', 'information', 'heading']) {
      const ids = acceptable.filter((c) => c.classification === decision).map((c) => c.id)
      if (ids.length) ops.push({ op: 'bulk', ids, decision })
    }
    if (ops.length) apply(ops)
  }
  const sug = summary?.suggested || {}
  const diffSum = summary?.diff
  const [removedOpen, setRemovedOpen] = useState(false)

  const statusLabel =
    saveStatus === 'saving'
      ? t('chain.ing.save.saving')
      : saveStatus === 'saved'
        ? t('chain.ing.save.saved')
        : saveStatus === 'conflict'
          ? t('chain.ing.save.conflict')
          : t('chain.ing.save.error')

  const selCount = selectedIds.length
  const page = visible.slice(first, first + STEP).filter((c) => !c.frontKind)
  const allVisibleSelected = page.length > 0 && page.every((c) => selected.has(c.id))

  return (
    <div
      ref={rootRef}
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto"
      onKeyDown={onKeyDown}
    >
      {editing && cursor?.id === editing.id && (
        <Modal
          open
          persistent
          fitChanges
          title={windowTitle(t('importUx.edit'))}
          onClose={cancelEdit}
        >
          <CandidateEditor
            cand={cursor}
            mode={editing.mode}
            onSave={(ops) => saveEdit(cursor.id, ops)}
            onSplit={(at) => doSplit(cursor.id, at)}
            onCancel={cancelEdit}
          />
        </Modal>
      )}
      {rejection && (
        <ConfirmModal
          open
          title={t('chain.ing.dec.reject')}
          message={t('importUx.rejectScope', {
            n: rejection.ids.length,
            outside: rejection.outside,
          })}
          confirmLabel={t('chain.ing.dec.reject')}
          confirmDisabled={locked || savePaused}
          onConfirm={() => {
            if (locked || savePaused) return
            apply({ op: 'bulk', ids: rejection.ids, decision: 'reject' })
            setSelected(new Set())
            setRejection(null)
          }}
          onClose={() => setRejection(null)}
        />
      )}
      {consent && (
        <ConfirmModal
          open
          title={t(consent.items.some(risksRichLoss) ? 'importUx.confirmTitle' : 'confirm.title')}
          message={t(
            consent.items.some(risksRichLoss) ? 'importUx.confirmBody' : 'importUx.structure',
          )}
          confirmLabel={t(consent.items.some(risksRichLoss) ? 'importUx.confirm' : 'confirm.ok')}
          confirmDisabled={locked || savePaused}
          onConfirm={confirmChange}
          onClose={() => setConsent(null)}
        >
          <ul className="mt-2 space-y-1 text-sm text-ui-text">
            {consent.items.map((c) => (
              <li key={c.id} className="[overflow-wrap:anywhere]">
                {c.fullClauseNo || c.clauseNo || c.seq} · {c.text.slice(0, 120)}
                {c.text.length > 120 && '…'}
                {c.rich?.state === 'ready' && (
                  <p>
                    {t('chain.ing.rich.ready', {
                      tables: c.rich.tables || 0,
                      images: c.rich.images || 0,
                    })}
                  </p>
                )}
              </li>
            ))}
          </ul>
          {consent.items.some(risksRichLoss) && (
            <p className="mt-2 text-sm text-ui-warn">{t('importUx.structure')}</p>
          )}
          {consent.op.op === 'merge' && (
            <p className="mt-2 text-sm text-ui-warn">{t('importUx.mergeWarn')}</p>
          )}
        </ConfirmModal>
      )}
      <div className={detail ? 'max-h-[43vh] shrink-0 overflow-auto' : 'shrink-0'}>
        {/* özet + kayıt durumu */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-ui-line px-3 py-1.5 text-[12px]">
          {detail && (
            <>
              <span data-testid="tally" className="flex flex-wrap items-center gap-1.5">
                <Badge tone="neutral">{t('chain.ing.sum.total', { n: tally.total })}</Badge>
                {tally.total > tally.undecided && (
                  <>
                    <span className="self-center font-medium">{t('chain.ing.sum.decided')}</span>
                    <Badge tone="accent">
                      {t('chain.ing.dec.requirement')} {tally.requirement}
                    </Badge>
                    <Badge tone="info">
                      {t('chain.ing.dec.information')} {tally.information}
                    </Badge>
                    <Badge tone="violet">
                      {t('chain.ing.dec.heading')} {tally.heading}
                    </Badge>
                    <Badge tone="err">
                      {t('chain.ing.dec.reject')} {tally.reject}
                    </Badge>
                    <Badge tone="warn">
                      {t('chain.ing.dec.clause')} {tally.clause}
                    </Badge>
                  </>
                )}
                <Badge tone={tally.undecided ? 'warn' : 'ok'} data-testid="tally-undecided">
                  {t('chain.ing.sum.undecided', { n: tally.undecided })}
                </Badge>
              </span>
              <span className="text-ui-text-3" title={t('chain.ing.sum.suggestedHint')}>
                {t('chain.ing.sum.suggested', {
                  r: sug.requirement ?? 0,
                  i: sug.information ?? 0,
                  h: sug.heading ?? 0,
                })}
              </span>
            </>
          )}
          <span
            data-testid="save-status"
            data-status={saveStatus}
            role="status"
            className={`ml-auto text-[12px] font-semibold ${
              saveStatus === 'error' || saveStatus === 'conflict' ? 'text-ui-err' : 'text-ui-text-3'
            }`}
          >
            <StatusText name={saveStatus}>{statusLabel}</StatusText>
          </span>
        </div>

        {(summary.sheetReview || /\.xlsx$/i.test(proposal.sourceFileName || '')) && (
          <WorkbookLossNotice
            structure={summary.sheetReview?.structure}
            en={lang === 'en'}
            preview
          />
        )}
        {detail && (
          <FrontMatterNotice
            report={report}
            rows={visible}
            selected={selected}
            onlyBody={() => {
              lastToggle.current = null
              setSelected(new Set(mainRows.map((row) => row.id)))
            }}
            toggle={focusMode ? undefined : selectGroup}
            disabled={locked || savePaused}
          />
        )}
        {saveStatus === 'conflict' && (
          <div
            role="alert"
            data-testid="conflict-banner"
            className="mx-3 mt-2 flex flex-wrap items-center gap-2 rounded-md border border-ui-warn/50 bg-ui-warn-bg px-3 py-2 text-[13px] text-ui-warn"
          >
            <span className="font-semibold">{t('chain.ing.conflict')}</span>
            <Button size="sm" onClick={reloadNow} loading={reloading} data-testid="conflict-reload">
              {t('chain.ing.reload')}
            </Button>
            <p className="basis-full text-xs">{t('focusReview.reloadDiscards')}</p>
          </div>
        )}
        {saveStatus === 'error' && (
          <div
            role="alert"
            className="mx-3 mt-2 flex flex-wrap items-center gap-2 rounded-md border border-ui-err/40 bg-ui-err-bg px-3 py-2 text-[13px] text-ui-err"
          >
            <span className="font-semibold">
              {importError({ code: saveError?.code }, t, 'chain.ing.save.error')}
            </span>
            <Button
              size="sm"
              onClick={retryNow}
              disabled={reloading}
              data-testid="triage-save-retry"
            >
              {t('app.retry')}
            </Button>
            <Button size="sm" onClick={reloadNow} loading={reloading}>
              {t('chain.ing.reload')}
            </Button>
            <p className="basis-full text-xs">{t('focusReview.reloadDiscards')}</p>
          </div>
        )}
        <ErrorBanner details={actionRef} onDismiss={() => setActionError('')}>
          {actionError}
        </ErrorBanner>

        {pages.size > 0 && (
          <div role="alert" className="mx-3 my-1 rounded bg-ui-warn-bg p-2 text-xs text-ui-text">
            <OcrWarnings view={ocr} />
          </div>
        )}
        {summary?.rich && (
          <div className="px-3 pt-2">
            <RichIngestionNotice summary={summary} revision={revision} />
          </div>
        )}
        {!revision && !summary?.sgd && wordFormatWarning(summary) && (
          <WordImportChoice
            wordImport={wordImport}
            proposal={proposal}
            disabled={saveStatus !== 'saved' || reloading}
          />
        )}

        {/* araç çubuğu */}
        {detail && (
          <div
            role="toolbar"
            aria-label={t('chain.ing.toolbar')}
            className="flex flex-wrap items-center gap-2 px-3 py-1.5"
          >
            <input
              ref={filterRef}
              type="search"
              value={filters.query}
              onChange={(e) => setFilters((f) => ({ ...f, query: e.target.value }))}
              data-ot-arama=""
              placeholder={t('chain.ing.filter.search')}
              aria-label={t('chain.ing.filter.search')}
              className="ui-focus h-8 w-44 rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px] text-ui-text"
            />
            <label className="flex items-center gap-1 text-[12px] font-semibold text-ui-text-2">
              <input
                type="checkbox"
                checked={filters.undecided}
                onChange={(e) => setFilters((f) => ({ ...f, undecided: e.target.checked }))}
                data-testid="filter-undecided"
              />
              {t('chain.ing.filter.undecided')}
            </label>
            <label className="flex items-center gap-1 text-[12px] font-semibold text-ui-text-2">
              <input
                type="checkbox"
                checked={filters.lowConf !== ''}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, lowConf: e.target.checked ? 0.7 : '' }))
                }
                data-testid="filter-lowconf"
              />
              {t('chain.ing.filter.lowConf')}
            </label>
            <select
              value={filters.cls}
              onChange={(e) => setFilters((f) => ({ ...f, cls: e.target.value }))}
              aria-label={t('chain.ing.filter.cls')}
              data-testid="filter-class"
              className="ui-focus h-8 rounded-md border border-ui-field bg-ui-surface px-2 text-[12px] text-ui-text"
            >
              <option value="">{t('chain.ing.filter.clsAll')}</option>
              <option value="requirement">{t('chain.ing.sug.requirement')}</option>
              <option value="information">{t('chain.ing.sug.information')}</option>
              <option value="heading">{t('chain.ing.sug.heading')}</option>
            </select>
            <select
              data-testid="filter-content"
              aria-label={t('importUx.content')}
              value={filters.content}
              onChange={(e) => setFilters((f) => ({ ...f, content: e.target.value }))}
              className="ui-focus h-8 max-w-full rounded-md border border-ui-field bg-ui-surface px-2 text-xs text-ui-text"
            >
              <option value="">{t('importUx.content')}</option>
              <option value="images">{t('importUx.images')}</option>
              <option value="tables">{t('importUx.tables')}</option>
              <option value="problems">{t('importUx.problems')}</option>
            </select>
            {filters.content === 'problems' && (
              <span className="text-xs text-ui-text-2">{t('importUx.criteria')}</span>
            )}
            {revision && (
              <select
                value={filters.diff}
                onChange={(e) => setFilters((f) => ({ ...f, diff: e.target.value }))}
                aria-label={t('chain.ing.filter.diff')}
                data-testid="filter-diff"
                className="ui-focus h-8 rounded-md border border-ui-field bg-ui-surface px-2 text-[12px] text-ui-text"
              >
                <option value="">{t('chain.ing.filter.diffAll')}</option>
                {DIFF_STATES.filter((k) => k !== 'removed').map((k) => (
                  <option key={k} value={k}>
                    {t(diffLabelKey(k))}
                  </option>
                ))}
                <option value="review">{t('ing.filter.review')}</option>
              </select>
            )}
            {visible.length > STEP && (
              <>
                {!focusMode && (
                  <Button
                    size="sm"
                    data-testid="select-filtered"
                    disabled={locked || savePaused || mainRows.every((c) => selected.has(c.id))}
                    onClick={() => {
                      lastToggle.current = null
                      selectGroup(mainRows)
                    }}
                  >
                    {t('importUx.selectFiltered', { n: mainRows.length })}
                  </Button>
                )}
                <span className="text-xs text-ui-text-2">{t('importUx.scope')}</span>
              </>
            )}
            <span className="mx-1 h-5 w-px bg-ui-line" aria-hidden="true" />
            <select
              value={minConf}
              onChange={(e) => setMinConf(Number(e.target.value))}
              aria-label={t('chain.ing.accept.min')}
              data-testid="accept-min"
              className="ui-focus h-8 rounded-md border border-ui-field bg-ui-surface px-2 text-[12px] text-ui-text"
            >
              {[0.5, 0.6, 0.7, 0.8, 0.9].map((v) => (
                <option key={v} value={v}>
                  ≥ {formatPercent(Math.round(v * 100))}
                </option>
              ))}
            </select>
            <Button
              size="sm"
              variant="soft"
              disabled={!acceptable.length || locked || savePaused}
              onClick={acceptVisible}
              data-testid="accept-suggestions"
            >
              {t('chain.ing.accept', { n: acceptable.length })}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setPreviewOpen(!previewOpen)
                setSourceTab(!previewOpen)
              }}
              aria-pressed={previewOpen}
            >
              {t('chain.ing.preview.toggle')}
            </Button>
            {previewOpen && (
              <>
                <label className="hidden items-center gap-1 text-xs text-ui-text-2 xl:flex">
                  {t('importUx.width')}
                  <input
                    type="range"
                    min={24}
                    max={60}
                    value={width}
                    onChange={(e) => setWidth(Number(e.target.value))}
                  />
                </label>
                <Button size="sm" className="xl:hidden" onClick={() => setSourceTab(!sourceTab)}>
                  {t(sourceTab ? 'chain.ing.table' : 'chain.ing.preview.title')}
                </Button>
              </>
            )}
            <Button
              ref={focusToggle}
              size="sm"
              aria-pressed={focusMode}
              disabled={Boolean(editing)}
              onClick={toggleFocus}
              className="motion-reduce:transition-none"
              data-testid="triage-focus-toggle"
            >
              {t(focusMode ? 'focusReview.table' : 'focusReview.open')}
            </Button>
          </div>
        )}

        {/* toplu karar şeridi */}
        {detail && !focusMode && selCount > 0 && (
          <div
            data-testid="bulk-bar"
            className="mx-3 mb-2 flex flex-wrap items-center gap-2 rounded-md border border-ui-accent/40 bg-ui-accent-soft px-3 py-1.5"
          >
            <span className="text-[12px] font-bold text-ui-accent-soft-fg">
              {t('chain.ing.bulk.selected', { n: selCount })}
              {outside > 0 && ` · ${t('importUx.outside', { n: outside })}`}
            </span>
            {DECISIONS.map((d) => (
              <Button
                key={d.key}
                size="sm"
                onClick={() => {
                  decideMany(selectedIds, d.key)
                  if (d.key !== 'reject' || !outside) setSelected(new Set())
                }}
                disabled={locked || savePaused}
                data-testid={`bulk-${d.key}`}
              >
                {d.num} · {t(d.labelKey)}
              </Button>
            ))}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                if (locked || savePaused) return
                decideMany(selectedIds, null)
                setSelected(new Set())
              }}
            >
              {t('chain.ing.bulk.clear')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
              {t('chain.ing.bulk.deselect')}
            </Button>
          </div>
        )}

        {/* güncelleme özeti */}
        {detail && revision && diffSum && (
          <RevisionSummary
            diff={{
              // `renumbered` sunucu özetinde yoktur: adaylardaki bayraktan sayılır.
              renumbered: candidates.filter((c) => c.diff?.renumbered).length,
              ...diffSum,
            }}
            active={filters.diff}
            onFilter={(k) => setFilters((f) => ({ ...f, diff: k }))}
            removedOpen={removedOpen}
            onToggleRemoved={() => setRemovedOpen((o) => !o)}
          />
        )}
      </div>

      {!detail && (
        <TriagePreview
          candidates={candidates}
          revision={revision}
          removedItems={diffSum?.removedItems}
          marks={initialPurpose?.content !== 'structured'}
          projectId={projectId}
          images={images}
          disabled={locked || savePaused}
          onRich={chooseRich}
        />
      )}
      {/* tablo + kaynak */}
      {detail && (
        <div className="flex min-h-52 flex-1 gap-3 px-2 pb-2 sm:px-3">
          {focusMode ? (
            <div
              ref={focusCard}
              className={`min-h-0 min-w-0 flex-1 overflow-y-auto py-1 ${sourceTab && previewOpen ? 'hidden xl:block' : ''}`}
              data-testid="triage-focus"
            >
              <FocusItemCard
                title={
                  cursor
                    ? cursor.title ||
                      cursor.fullClauseNo ||
                      cursor.clauseNo ||
                      t('focusReview.clause', { number: cursor.seq ?? curIdx + 1 })
                    : t('chain.ing.empty')
                }
                headingRef={focusHeading}
                completed={tally.total - tally.undecided}
                total={tally.total}
                progressKey="focusReview.decided"
                position={(curIdx ?? 0) + 1}
                count={visible.length}
                onPrevious={curIdx > 0 ? () => moveTo(curIdx - 1) : undefined}
                onSkip={curIdx < visible.length - 1 ? () => moveTo(curIdx + 1) : undefined}
                keysHint="focusReview.triageKeys"
                actions={
                  cursor && (
                    <>
                      {DECISIONS.map((decision) => (
                        <Button
                          key={decision.key}
                          size="sm"
                          disabled={locked || savePaused}
                          variant={cursor.decision === decision.key ? 'primary' : 'secondary'}
                          aria-pressed={cursor.decision === decision.key}
                          aria-keyshortcuts={String(decision.num)}
                          className="motion-reduce:transition-none"
                          onClick={() => decideFocused(decision.key)}
                        >
                          <kbd aria-hidden="true">{decision.num}</kbd>
                          {t(decision.labelKey)}
                        </Button>
                      ))}
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={!cursor.decision || locked || savePaused}
                        aria-keyshortcuts="0"
                        onClick={() => decideFocused(null)}
                        className="motion-reduce:transition-none"
                      >
                        {t('focusReview.clearDecision')}
                      </Button>
                    </>
                  )
                }
              >
                {cursor && (
                  <>
                    <div className="flex flex-wrap items-center gap-2 [overflow-wrap:anywhere] text-xs text-ui-text-2">
                      {cursor.title && (cursor.fullClauseNo || cursor.clauseNo) && (
                        <span className="font-mono">{cursor.fullClauseNo || cursor.clauseNo}</span>
                      )}
                      {cursor.page != null && (
                        <span>{t('focusReview.page', { number: cursor.page })}</span>
                      )}
                      <Badge tone={CLASS_TONE[cursor.classification] || 'neutral'}>
                        {t(`chain.ing.dec.${cursor.classification}`)}
                      </Badge>
                      <span title={t('chain.ing.confidence')}>
                        {formatPercent(Math.round((cursor.confidence || 0) * 100))}
                      </span>
                      <span title={cursor.rule}>{ruleText(cursor.rule, t)}</span>
                      {revision && <DiffBadges cand={cursor} />}
                    </div>
                    {cursor.headingPath?.length > 0 && (
                      <p className="[overflow-wrap:anywhere] text-xs text-ui-text-3">
                        {cursor.headingPath.join(' › ')}
                      </p>
                    )}
                    {cursor.rich?.state === 'ready' && cursor.rich.preview?.length ? (
                      <RichPreview
                        cand={cursor}
                        t={t}
                        className="text-sm leading-relaxed text-ui-text"
                      />
                    ) : (
                      <p className="whitespace-pre-wrap [overflow-wrap:anywhere] text-sm leading-relaxed text-ui-text">
                        {cursor.text}
                      </p>
                    )}
                    <CapturedAttrs cand={cursor} t={t} />
                    {revision && cursor.diff && <DiffBody cand={cursor} />}
                  </>
                )}
              </FocusItemCard>
            </div>
          ) : (
            <div
              className={`min-w-0 flex-1 overflow-auto rounded-md border border-ui-line bg-ui-surface ${sourceTab && previewOpen ? 'hidden xl:block' : ''}`}
            >
              <table
                ref={gridRef}
                role="grid"
                tabIndex={0}
                aria-label={t('chain.ing.table')}
                aria-activedescendant={cursor ? `cand-${cursor.id}` : undefined}
                data-testid="triage-grid"
                className="w-full min-w-[820px] border-collapse text-left outline-none focus-visible:ring-2 focus-visible:ring-ui-focus"
              >
                <thead className="sticky top-0 z-10 bg-ui-surface-2 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
                  <tr className="border-b border-ui-line">
                    <th className="w-7 px-1.5 py-1">
                      <label className="ui-check-hit">
                        <input
                          type="checkbox"
                          checked={allVisibleSelected}
                          disabled={!page.length || locked || savePaused}
                          data-testid="select-page"
                          aria-label={t('importUx.selectPage', { n: page.length })}
                          title={t('importUx.selectPage', { n: page.length })}
                          onChange={() => selectGroup(page)}
                          className="h-3.5 w-3.5"
                        />
                      </label>
                    </th>
                    <th scope="col" className="w-20 px-1.5 py-1">
                      {t('chain.ing.col.clause')}
                    </th>
                    <th scope="col" className="w-9 px-1 py-1 text-center">
                      {t('chain.ing.col.page')}
                    </th>
                    <th scope="col" className="min-w-[24rem] px-1.5 py-1">
                      {t('chain.ing.col.text')}
                    </th>
                    <th scope="col" className="w-[150px] px-1.5 py-1">
                      {t('chain.ing.col.suggestion')}
                    </th>
                    <th scope="col" className="w-[150px] px-1.5 py-1">
                      {t('chain.ing.col.decision')}
                    </th>
                    {revision && (
                      <th scope="col" className="w-[96px] px-1.5 py-1">
                        {t('chain.ing.col.diff')}
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {visible.length === 0 && (
                    <tr>
                      <td
                        colSpan={revision ? 7 : 6}
                        className="px-3 py-8 text-center text-[13px] text-ui-text-3"
                      >
                        {t('chain.ing.empty')}
                      </td>
                    </tr>
                  )}
                  {shown.map((g, gi) => {
                    const pending = g.shownItems.filter((c) => !c.decision).length
                    const sectionBody = g.shownItems.filter((c) => !c.frontKind)
                    const allSel =
                      sectionBody.length > 0 && sectionBody.every((c) => selected.has(c.id))
                    return (
                      <FragmentGroup key={`${gi}-${g.key}`}>
                        {g.path.length > 0 && (
                          <tr
                            data-testid="group-row"
                            className="border-b border-ui-line bg-ui-surface-3/60"
                          >
                            <td className="px-1.5 py-1">
                              <label className="ui-check-hit">
                                <input
                                  type="checkbox"
                                  checked={allSel}
                                  disabled={!sectionBody.length || locked || savePaused}
                                  aria-label={t('chain.ing.selectSection', {
                                    name: g.path[g.path.length - 1],
                                  })}
                                  onChange={() => selectGroup(sectionBody)}
                                  className="h-3.5 w-3.5"
                                  data-testid="group-select"
                                />
                              </label>
                            </td>
                            <th
                              scope="rowgroup"
                              colSpan={revision ? 6 : 5}
                              className="px-1.5 py-1 text-left text-[12px] font-bold text-ui-text-2"
                            >
                              {g.path.join(' › ')}
                              <span className="ml-2 font-normal text-ui-text-3">
                                {t('chain.ing.group.count', { n: g.shownItems.length, p: pending })}
                              </span>
                            </th>
                          </tr>
                        )}
                        {g.shownItems.map((c) => (
                          <Row
                            key={c.id}
                            cand={c}
                            isCursor={cursor?.id === c.id}
                            selected={selected.has(c.id)}
                            revision={revision}
                            disabled={locked || savePaused}
                            onCursor={setCursorId}
                            onToggle={toggle}
                            onDecide={decideOne}
                            onEditStart={startEdit}
                            onRich={chooseRich}
                            projectId={projectId}
                            images={images}
                            t={t}
                          />
                        ))}
                      </FragmentGroup>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          {previewOpen && (
            <aside
              aria-label={t('chain.ing.preview.title')}
              style={{ '--source-width': width + '%' }}
              className={`min-w-0 shrink-0 flex-col overflow-hidden rounded-md border border-ui-line bg-ui-surface w-full xl:flex xl:w-[var(--source-width)] ${sourceTab ? 'flex' : 'hidden'}`}
            >
              <div className="shrink-0 truncate border-b border-ui-line bg-ui-surface-2 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
                {t('chain.ing.preview.title')} · {proposal.sourceFileName}
              </div>
              <div className="min-h-0 flex-1 overflow-auto">
                {src.error && (
                  <Button size="sm" onClick={() => setSrcRetry((n) => n + 1)}>
                    {t('app.retry')}
                  </Button>
                )}
                <SourcePreview
                  text={src.text}
                  loading={src.loading}
                  error={src.error}
                  candidate={cursor}
                  candidates={candidates}
                  onPick={(id) => {
                    if (!idxOf.has(id)) {
                      setActionError(t('importUx.filtered'))
                      return
                    }
                    setSourceTab(false)
                    moveTo(idxOf.get(id))
                  }}
                  projectId={projectId}
                  proposalId={proposal.id}
                  version={triage.version}
                  getVersion={triage.getVersion}
                  saved={saveStatus === 'saved' && !reloading}
                />
              </div>
            </aside>
          )}
        </div>
      )}

      {/* alt çubuk */}
      {!detail && (
        <div className="sticky bottom-0 z-10 mt-auto flex shrink-0 flex-wrap items-center gap-3 border-t border-ui-line bg-ui-surface px-3 py-2 sm:pr-20">
          <Button onClick={() => leave(onBack)} disabled={advancing || reloading}>
            {t('chain.ing.back')}
          </Button>
          <button
            type="button"
            data-testid="triage-detail"
            className="ui-focus rounded text-[13px] font-semibold text-ui-accent-soft-fg underline"
            onClick={() => showView('detail')}
          >
            {t('ing.pv.detail')}
          </button>
          <span className="ml-auto text-xs tabular-nums text-ui-text-2" data-testid="preview-total">
            {t('ing.pv.total', { n: candidates.length })}
          </span>
          <Button
            variant="soft"
            loading={advancing}
            disabled={reloading || savePaused}
            onClick={nextAsShown}
            data-testid="to-commit"
          >
            {t(revision ? 'ing.pv.update' : 'ing.pv.asIs')}
          </Button>
        </div>
      )}
      {detail && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-ui-line bg-ui-surface px-3 py-2 sm:pr-20">
          {!focusMode && visible.length > STEP && (
            <div className="flex items-center gap-1 text-xs text-ui-text-2">
              <Button size="sm" disabled={!first} onClick={() => moveTo(first - STEP)}>
                {t('importUx.prev')}
              </Button>
              {first + 1}–{Math.min(first + STEP, visible.length)} / {visible.length}
              <Button
                size="sm"
                disabled={first + STEP >= visible.length}
                onClick={() => moveTo(first + STEP)}
              >
                {t('importUx.next')}
              </Button>
            </div>
          )}
          <Button
            size="sm"
            disabled={!triage.canUndo || locked}
            onClick={() => triage.replay('undo')}
          >
            {t('importUx.undo')}
          </Button>
          <Button
            size="sm"
            disabled={!triage.canRedo || locked}
            onClick={() => triage.replay('redo')}
          >
            {t('importUx.redo')}
          </Button>
          <Button onClick={() => leave(onBack)} disabled={advancing || reloading}>
            {t('chain.ing.back')}
          </Button>
          <button
            type="button"
            data-testid="triage-simple"
            className="ui-focus rounded text-[13px] font-semibold text-ui-accent-soft-fg underline"
            onClick={() => {
              setFocusMode(false)
              showView('preview')
            }}
          >
            {t('ing.pv.simple')}
          </button>
          {!focusMode && (
            <>
              <Button
                disabled={!cursor || locked || savePaused}
                onClick={() => startEdit(cursor.id, 'edit')}
                data-testid="edit-btn"
              >
                {t('importUx.edit')}
              </Button>
              <Button
                disabled={!neighbour || savePaused || locked}
                onClick={() => cursor && doMerge(cursor.id)}
                data-testid="merge-btn"
                title={neighbour ? t('chain.ing.mergeHint') : t('importUx.neighbour')}
              >
                {t('chain.ing.merge')} <kbd className="ui-kbd ml-1">m</kbd>
              </Button>
              <Button
                disabled={!cursor || savePaused || locked}
                onClick={() => cursor && startEdit(cursor.id, 'split')}
                data-testid="split-btn"
              >
                {t('chain.ing.splitBtn')} <kbd className="ui-kbd ml-1">s</kbd>
              </Button>
              <span className="hidden text-[11px] text-ui-text-3 lg:inline">
                {t('chain.ing.keysHelp')}
              </span>
            </>
          )}
          <Button
            variant="soft"
            className="ml-auto"
            loading={advancing}
            disabled={reloading}
            onClick={next}
            data-testid="to-commit"
          >
            {t('chain.ing.toCommit')}
          </Button>
        </div>
      )}
    </div>
  )
}

// Tablo gövdesinde <Fragment> yerine: anahtarlı grup sarmalayıcısı.
function FragmentGroup({ children }) {
  return <>{children}</>
}
