// ============================================================================
//  DocumentTitleBar.jsx — Dokümanın üst satırı: kimlik kutusu (kod, ad, sorumlu, sürüm, durum),
//  araçlar ve pencere düğmeleri. Canlı görünüm, Geçmiş ve kaynak karşılaştırma aynı satırı çizer;
//  kip değişince parçalar yer değiştirmez. Yerleşim satırın enine bakar: styles/document-windows.css.
// ============================================================================
import { Children, Fragment, useId, useRef, useState } from 'react'
import useViewportPopup from '../../hooks/useViewportPopup.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { revisionHint, revisionText } from '../../utils/docRevision.js'
import CmsInboundNotice from '../integrations/CmsInboundNotice.jsx'
import { IconInfo, IconLock, IconUser } from '../common/Icons.jsx'

/**
 * Yan yana araçlar tek kümedir. `slots` yazma kipindeki araçların sayısıdır; yerleri her kipte
 * ayrılır, böylece solundaki kip seçici kip değişince kaymaz.
 */
export function DocumentTools({ slots, children }) {
  const tools = Children.toArray(children)
  return (
    <div
      style={{ '--doc-icons': slots.icons, '--doc-words': slots.words }}
      data-testid="doc-primary-tools"
    >
      {tools.length > 0 && (
        <div className="gx-document-tools rounded-lg border border-ui-line bg-ui-surface">
          {tools.map((tool, i) => (
            <Fragment key={tool.key}>
              {i > 0 && <span aria-hidden="true" className="h-4 border-l border-ui-line" />}
              {tool}
            </Fragment>
          ))}
        </div>
      )}
    </div>
  )
}

/** Satırdaki simgenin açıklaması. Kutusu satırın altında açılır, içeriği itmez. */
function ViewHelp({ title, text, icon: Icon = IconInfo, testId = 'doc-view-help' }) {
  const { t } = useLang()
  const [open, setOpen] = useState(false)
  const id = useId()
  const button = useRef(null)
  const note = useRef(null)
  useViewportPopup(open, button, note, { align: 'start', gap: 8 })
  return (
    <div
      className="relative -ml-2 flex shrink-0"
      onBlur={() => setOpen(false)}
      onKeyDown={(event) => {
        if (!open || event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        setOpen(false)
      }}
    >
      <button
        ref={button}
        type="button"
        className="ui-focus -my-1 inline-flex h-7 w-7 items-center justify-center rounded-full text-ui-text-3 hover:bg-ui-surface-3 hover:text-ui-text"
        aria-label={t('creation.about', { field: title })}
        title={title}
        aria-expanded={open}
        aria-controls={id}
        aria-describedby={open ? id : undefined}
        onClick={() => setOpen(!open)}
        data-gate-free=""
        data-testid={testId}
      >
        <Icon size={16} />
      </button>
      <p
        ref={note}
        id={id}
        hidden={!open}
        className="fixed z-30 w-80 overflow-y-auto whitespace-normal rounded-lg border border-ui-line bg-ui-surface p-3 text-[13px] font-normal leading-5 text-ui-text shadow-e2"
      >
        {text}
      </p>
    </div>
  )
}

export default function DocumentTitleBar({
  projectId,
  doc,
  office = false,
  phone = false,
  owner,
  people,
  help,
  readOnlyNote,
  pending,
  status,
  windowControls,
  children,
}) {
  const { t, lang } = useLang()
  const [expanded, setExpanded] = useState(false)
  const version = revisionText(doc, t)
  const stock = doc.stockNumber && `${t('spec.field.stockShort')}: ${doc.stockNumber}`
  const withVersion = (text) => [text, version].filter(Boolean).join(' · ')
  return (
    <header
      className={`gx-page-bar gx-editor-bar mx-3 ${office ? 'my-1' : 'my-2'}`}
      data-layout={office ? 'office' : 'document'}
    >
      <div className="gx-editor-line">
        <div className="gx-document-identity">
          <span
            className="truncate rounded bg-ui-accent-soft px-1.5 py-0.5 font-mono text-xs font-bold text-ui-accent-soft-fg"
            title={withVersion([doc.documentNumber, doc.code, stock].filter(Boolean).join(' · '))}
            data-testid="doc-code"
          >
            {doc.documentNumber || doc.code}
          </span>
          <div className="gx-document-name">
            <h1
              data-motion-title=""
              data-preserve-case=""
              className={phone ? undefined : 'truncate'}
              title={withVersion(doc.title)}
            >
              {phone ? (
                <button
                  type="button"
                  className="ui-focus -mx-1 block max-h-[25dvh] w-[calc(100%+0.5rem)] overflow-y-auto rounded px-1 text-left leading-5 [overflow-wrap:anywhere]"
                  aria-expanded={expanded}
                  aria-label={`${doc.title} · ${lang === 'en' ? 'Full title' : 'Tam başlık'}`}
                  onClick={() => setExpanded((open) => !open)}
                >
                  <span data-preserve-case="" className={expanded ? 'block' : 'line-clamp-2'}>
                    {doc.title}
                  </span>
                </button>
              ) : (
                doc.title
              )}
            </h1>
            <div className="gx-document-meta text-xs text-ui-text-2">
              <div data-testid="doc-owner" title={owner.hint}>
                <span className="sr-only">{t('spec.owner.label')}</span>
                <button
                  type="button"
                  disabled={!owner.onOpen}
                  onClick={owner.onOpen}
                  title={[owner.hint, owner.onOpen && owner.action].filter(Boolean).join(' · ')}
                  className="ui-focus inline-flex max-w-full items-center gap-1 rounded font-semibold text-ui-text enabled:underline enabled:decoration-dotted enabled:underline-offset-4"
                >
                  <IconUser size={14} aria-hidden="true" className="shrink-0" />
                  <span className="truncate">{owner.label}</span>
                </button>
              </div>
              {people}
              {readOnlyNote && (
                <>
                  <span role="status" className="sr-only" data-testid="doc-readonly-note">
                    {readOnlyNote}
                  </span>
                  <ViewHelp
                    icon={IconLock}
                    title={t('docHistory.readOnly')}
                    text={readOnlyNote}
                    testId="doc-readonly-open"
                  />
                </>
              )}
              {help && <ViewHelp {...help} />}
              {stock && (
                <span
                  className="truncate"
                  title={`${t('spec.field.stockNumber')}: ${doc.stockNumber}`}
                  data-testid="doc-stock-number"
                >
                  {stock}
                </span>
              )}
              {doc.documentNumber && (
                <CmsInboundNotice projectId={projectId} numbers={[doc.documentNumber]} compact />
              )}
              {pending}
              <div className="gx-document-state">
                {doc.versionLabel && (
                  <span
                    className="font-medium"
                    title={revisionHint(doc, t) || undefined}
                    data-testid="doc-version"
                    data-state={doc.versionState || undefined}
                  >
                    {version}
                  </span>
                )}
                {status}
              </div>
            </div>
          </div>
        </div>
        <div className="gx-editor-tools">{children}</div>
      </div>
      {windowControls}
    </header>
  )
}
