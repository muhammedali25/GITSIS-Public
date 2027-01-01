import Mark from '../../common/Mark.jsx'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useDocumentWindow } from '../../../context/DocumentWindow.jsx'
import { useLang } from '../../../context/LanguageContext.jsx'
import usePopupDismiss from '../../../hooks/usePopupDismiss.js'
import useViewportPopup from '../../../hooks/useViewportPopup.js'
import { IconInfo, IconClose } from '../../common/Icons.jsx'
import Tooltip from '../../ui/Tooltip.jsx'
import CommonSectionStatus from './CommonSectionStatus.jsx'

const labels = {
  en: {
    quality: 'Section content',
    all: 'All',
    missing: 'Empty',
    complete: 'Has content',
    unavailable: 'Unavailable',
    tips: 'Writing tip',
    close: 'Close',
    note: 'Includes saved content in subsections, cover details and automatic records. This does not assess quality or approval.',
    unavailableNote: 'The original heading is missing or you do not have access to it.',
    tools: 'Section actions',
    components: 'Get from product tree',
    blockDiagram: 'Insert block diagram',
    relate: 'Link to requirements',
    diagram: 'Insert diagram',
    links: 'Link requirement',
    tests: 'Review tests',
    references: 'Review references',
    versions: 'Review versions',
    interfaces: 'Interface management',
    counts: {
      interfaces: 'Interfaces',
      mechanicalInterfaces: 'Mechanical/physical interfaces',
      electricalInterfaces: 'Electrical interfaces',
      dataInterfaces: 'Data interfaces',
    },
    write: 'Add text',
    skip: 'Not applicable',
    none: 'None',
    skipHint: 'This section does not apply to this document.',
    noneHint: 'This section applies, but there is nothing to report.',
    automatic: 'Automatic records',
  },
  tr: {
    quality: 'Bölüm doluluğu',
    all: 'Tümü',
    missing: 'Boş',
    complete: 'İçerik var',
    unavailable: 'Erişilemiyor',
    tips: 'Yazım ipucu',
    close: 'Kapat',
    note: 'Alt bölümlerdeki kayıtlı içerik, kapak bilgileri ve otomatik kayıtlar da sayılır. Doluluk, kalite veya onay durumunu göstermez.',
    unavailableNote: 'Özgün başlık kaldırılmış veya başlığa erişim izniniz yok.',
    tools: 'Bölüm işlemleri',
    components: 'Ürün ağacından getir',
    blockDiagram: 'Blok diyagramı ekle',
    relate: 'Gereksinimlerle ilişkilendir',
    diagram: 'Diyagram ekle',
    links: 'Gereksinim bağla',
    tests: 'Testleri incele',
    references: 'Referansları incele',
    versions: 'Sürümleri incele',
    interfaces: 'Arayüz yönetimi',
    counts: {
      interfaces: 'Arayüzler',
      mechanicalInterfaces: 'Mekanik/fiziksel arayüzler',
      electricalInterfaces: 'Elektriksel arayüzler',
      dataInterfaces: 'Veri arayüzleri',
    },
    write: 'Metin ekle',
    skip: 'Uygulanabilir değil',
    none: 'Yoktur',
    skipHint: 'Bu bölüm doküman için geçerli değil.',
    noneHint: 'Bu bölüm geçerli, ancak bildirilecek bir öğe yok.',
    automatic: 'Otomatik kayıt',
  },
}
const tone = { complete: 'text-ui-ok', missing: 'text-ui-warn', unavailable: 'text-ui-text-3' }
const link =
  'ui-focus rounded px-1 py-0.5 font-medium text-ui-accent-soft-fg hover:underline disabled:opacity-50'

export function SectionQuality({
  sections,
  currentId,
  onJump,
  compact = false,
  projectId,
  doc,
  blocked,
  onRefreshed,
}) {
  const { lang } = useLang()
  const text = labels[lang] || labels.tr
  const [filter, setFilter] = useState(compact ? null : 'all')
  const id = useId()
  const list = useRef(null)
  const counts = { complete: 0, missing: 0, unavailable: 0 }
  for (const entry of sections) counts[entry.status]++
  const active = filter && filter !== 'all' && !counts[filter] ? 'all' : filter
  useLayoutEffect(() => {
    const box = list.current
    if (!box) return
    // Keep the document and the outer panel stationary.
    const row = box.querySelector('[aria-current="location"]')?.closest('li')
    box.scrollTop = row ? Math.max(0, row.offsetTop - (box.clientHeight - row.offsetHeight) / 2) : 0
  }, [active, currentId])
  if (!sections.length) return null
  return (
    <section
      className="mb-3 rounded-lg border border-ui-line bg-ui-surface px-3 py-2.5 text-xs text-ui-text-2 print:hidden"
      aria-label={text.quality}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <strong className="text-[13px] text-ui-text">{text.quality}</strong>
        <button
          type="button"
          className={link}
          aria-controls={id}
          aria-expanded={active === 'all'}
          onClick={() => setFilter(active === 'all' ? null : 'all')}
        >
          {text.all} {sections.length}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {Object.keys(tone).map(
          (status) =>
            (status !== 'unavailable' || counts[status] > 0) && (
              <button
                key={status}
                type="button"
                className={`ui-focus rounded-md border border-ui-line px-2 py-1 font-semibold tabular-nums hover:bg-ui-surface-2 aria-expanded:bg-ui-surface-3 ${tone[status]}`}
                aria-expanded={active === status}
                aria-controls={id}
                disabled={!counts[status]}
                onClick={() => setFilter(active === status ? null : status)}
              >
                {text[status]} {counts[status]}
              </button>
            ),
        )}
      </div>
      {projectId &&
        doc?.id &&
        doc.purposeKey &&
        ['kapsam', 'kimlik', 'sistem', 'ozet'].every((key, i) => sections[i]?.key === key) && (
          <CommonSectionStatus
            key={projectId + '/' + doc.id}
            projectId={projectId}
            doc={doc}
            sections={sections}
            blocked={blocked}
            onRefreshed={onRefreshed}
          />
        )}
      <div id={id} hidden={!active}>
        {active && (
          <>
            <p className="my-2 leading-relaxed text-ui-text-3">
              {active === 'unavailable' ? text.unavailableNote : text.note}
            </p>
            <ul
              ref={list}
              className="relative max-h-64 divide-y divide-ui-line overflow-auto overscroll-contain"
            >
              {sections
                .filter((s) => active === 'all' || s.status === active)
                .map((s) => (
                  <li key={s.key} className="flex items-baseline justify-between gap-2 py-1">
                    {s.nodeId ? (
                      <button
                        type="button"
                        className={`${link} min-w-0 text-left [overflow-wrap:anywhere] ${s.nodeId === currentId ? 'bg-ui-accent-soft' : ''}`}
                        aria-current={s.nodeId === currentId ? 'location' : undefined}
                        onClick={() => onJump(s.nodeId)}
                      >
                        {[s.number, s.title].filter(Boolean).join(' ')}
                      </button>
                    ) : (
                      <span className="min-w-0 px-1 [overflow-wrap:anywhere]">{s.title}</span>
                    )}
                    <span className={`shrink-0 text-[11px] ${tone[s.status]}`}>
                      {text[s.status]}
                    </span>
                  </li>
                ))}
            </ul>
          </>
        )}
      </div>
    </section>
  )
}

// Keep display-only help outside the heading anchor and the printable document.
export function SectionInfo({ section, canWrite, blocked, onAction }) {
  const { lang } = useLang()
  const text = labels[lang] || labels.tr
  const [open, setOpen] = useState(false)
  const trigger = useRef(null)
  const panel = useRef(null)
  const id = useId()
  const label = [text.tips, section.number, section.title].filter(Boolean).join(' · ')
  const close = (restore) => {
    setOpen(false)
    if (restore) trigger.current?.focus({ preventScroll: true })
  }
  useViewportPopup(open, trigger, panel, { align: 'center', gap: 6 })
  usePopupDismiss(open, trigger, panel, close)
  useLayoutEffect(() => {
    if (open) panel.current?.focus({ preventScroll: true })
  }, [open])
  return (
    <span className="inline-flex shrink-0 self-center print:hidden">
      <Tooltip label={section.help || text.tips} disabled={open}>
        <button
          ref={trigger}
          type="button"
          aria-haspopup="dialog"
          aria-label={label}
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          className="ui-focus inline-flex h-6 w-6 items-center justify-center rounded-full text-ui-text-3 hover:bg-ui-surface-3 hover:text-ui-accent-soft-fg aria-expanded:bg-ui-accent-soft aria-expanded:text-ui-accent-soft-fg"
          onClick={() => setOpen((value) => !value)}
        >
          <IconInfo size={15} />
        </button>
      </Tooltip>
      {open &&
        createPortal(
          <div
            ref={panel}
            tabIndex={-1}
            role="dialog"
            id={id}
            aria-labelledby={id + '-title'}
            aria-describedby={section.help ? id + '-help' : undefined}
            style={{ visibility: 'hidden' }}
            className="fixed z-[100] w-80 overflow-auto overscroll-contain rounded-xl border border-ui-line bg-ui-surface p-3 text-ui-text shadow-e2 outline-none print:hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-1 flex items-center justify-between gap-2">
              <strong className="min-w-0 text-[13px] [overflow-wrap:anywhere]" id={id + '-title'}>
                {label}
              </strong>
              <button
                type="button"
                aria-label={text.close}
                className="ui-focus inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ui-text-2 hover:bg-ui-surface-3"
                onClick={() => close(true)}
              >
                <IconClose size={14} />
              </button>
            </div>
            <SectionTip
              section={section}
              canWrite={canWrite}
              blocked={blocked}
              onAction={onAction}
              helpId={id + '-help'}
              onDismiss={() => close(true)}
            />
          </div>,
          document.fullscreenElement || document.body,
        )}
    </span>
  )
}

export function SectionTip({ section, canWrite, blocked, onAction, onDismiss, helpId }) {
  const { lang } = useLang()
  const { onNavigate, paused } = useDocumentWindow()
  const text = labels[lang] || labels.tr
  const [expanded, setExpanded] = useState(false)
  const groupId = useId()
  const componentTools = section.key === 'bilesenler' && section.action === 'components' && canWrite
  const missing = section.status === 'missing'
  const action = (kind, label = text[kind], className = link) => (
    <button
      type="button"
      className={className}
      title={text[kind + 'Hint']}
      disabled={blocked || paused}
      onClick={() => {
        onDismiss?.()
        if (kind === 'interfaces' && onNavigate) return onNavigate('interface-management')
        onAction(section.nodeId, kind)
      }}
    >
      {label}
    </button>
  )
  return (
    <div className="text-[13px] leading-relaxed text-ui-text-2 [overflow-wrap:anywhere]">
      {section.help && <p id={helpId}>{section.help}</p>}
      {section.automatic != null && (
        <p className="mt-1 text-xs tabular-nums">
          {text.counts[section.auto] || text.automatic} {section.automatic}
        </p>
      )}
      <div className="-ml-1 mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 empty:hidden">
        {componentTools ? (
          <>
            <button
              type="button"
              className={link}
              aria-expanded={expanded}
              aria-controls={groupId}
              onClick={() => setExpanded((open) => !open)}
            >
              {text.tools}{' '}
              <span aria-hidden="true">
                <Mark>{expanded ? '▴' : '▾'}</Mark>
              </span>
            </button>
            <div
              id={groupId}
              hidden={!expanded}
              className={expanded ? 'flex flex-wrap gap-x-2' : ''}
            >
              {action('components')}
              {action('diagram', text.blockDiagram)}
              {action('links', text.relate)}
            </div>
          </>
        ) : (
          <>
            {['components', 'references', 'tests', 'versions', 'interfaces'].includes(
              section.action,
            ) && action(section.action)}
            {canWrite && ['links', 'diagram'].includes(section.action) && action(section.action)}
          </>
        )}
      </div>
      {canWrite && missing && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-ui-line pt-2 text-xs">
          <div className="flex flex-wrap gap-1.5 [&>button]:border [&>button]:border-ui-line [&>button]:px-2 [&>button]:py-1.5 [&>button]:hover:bg-ui-surface-2">
            {action('skip')}
            {action('none')}
          </div>
          {action(
            'write',
            text.write,
            'ui-focus rounded bg-ui-accent-soft px-2 py-1.5 font-semibold text-ui-accent-soft-fg hover:underline disabled:opacity-50',
          )}
        </div>
      )}
    </div>
  )
}
