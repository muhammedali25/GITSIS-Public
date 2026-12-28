import { useContext, useEffect, useId, useRef, useState } from 'react'
import { noneToReport, notApplicable } from './writing/purposeGuide.js'
import { StepLinks } from './tadSteps.js'
import { TadText, TadTextEditor } from './TadText.jsx'
import { isTadRich } from './tadText.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { tadAnchor, tadHeadingTitle, tadSections } from './tadModel.js'
import { IconChevron, IconEdit } from '../common/Icons.jsx'
import TadRequirementPicker from './TadRequirementPicker.jsx'

// Long documents should not request the entire link catalogue for every test on first paint.
function LinkedRequirements(props) {
  const anchor = useRef(null)
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === 'undefined')
  const ready = Boolean(props.onChange || props.onEntries) || visible
  useEffect(() => {
    if (ready || !anchor.current) return
    const reveal = () => setVisible(true)
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) reveal()
      },
      { rootMargin: '600px' },
    )
    observer.observe(anchor.current)
    window.addEventListener('beforeprint', reveal)
    return () => {
      observer.disconnect()
      window.removeEventListener('beforeprint', reveal)
    }
  }, [ready])
  return ready ? (
    <TadRequirementPicker {...props} />
  ) : (
    <div ref={anchor} className="min-h-5" aria-busy="true" />
  )
}

// Only the creation form shows all fields together. Saved sections use the same
// document collapse state and the test's single, version-checked writing editor.
function DocumentSection({ outline, sectionKey, label, title, fieldId, entries, children }) {
  const { t } = useLang()
  const id = tadAnchor(outline.nodeId, sectionKey)
  const active = outline.active === sectionKey
  const folded = !active && Boolean(outline.folded?.has(id))
  const edit = () => {
    if (!outline.start) return
    if (folded) outline.toggle(id)
    outline.start(sectionKey)
  }
  const editLabel = t('spec.s.edit2') + label + ' ' + title
  const bodyId = fieldId + '-body'
  return (
    <section
      id={'spec-node-' + id}
      data-heading-id={id}
      data-tad-section={sectionKey}
      className="min-w-0 py-2.5"
      aria-label={active ? label + ' ' + title : undefined}
      aria-labelledby={active ? undefined : fieldId}
    >
      {active ? (
        <StepLinks.Provider value={{ entries }}>{outline.editor}</StepLinks.Provider>
      ) : (
        <>
          <div className="flex items-center gap-3 [break-after:avoid]">
            <button
              type="button"
              className="ui-focus -ml-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-ui-text-3 hover:bg-ui-surface-3 print:hidden"
              aria-label={t(folded ? 'spec.expand' : 'spec.collapse') + ' ' + label + ' ' + title}
              aria-expanded={!folded}
              aria-controls={bodyId}
              onClick={() => outline.toggle(id)}
            >
              <IconChevron size={11} className={folded ? '' : 'rotate-90'} />
            </button>
            <h4
              id={fieldId}
              className="flex min-w-0 flex-1 items-baseline gap-3 text-[14px] font-bold leading-snug text-ui-text [overflow-wrap:anywhere]"
              onDoubleClick={outline.start ? edit : undefined}
            >
              <span className="shrink-0 tabular-nums text-ui-text-2">{label}</span>
              <span>{title}</span>
            </h4>
            {outline.start && (
              <button
                type="button"
                className="ui-focus inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-ui-text-2 hover:bg-ui-surface-3 print:hidden"
                onClick={edit}
                aria-label={editLabel}
                title={editLabel}
              >
                <IconEdit size={14} />
              </button>
            )}
          </div>
          <div
            id={bodyId}
            hidden={folded}
            className="mt-1 min-w-0 space-y-2 print:!block"
            onDoubleClick={
              outline.start
                ? (e) => {
                    if (!e.target.closest('button, input, a, details, select, textarea')) edit()
                  }
                : undefined
            }
          >
            {children}
          </div>
        </>
      )}
    </section>
  )
}

export default function TadSections({
  number,
  language,
  attributes,
  savedAttributes,
  preconditions,
  rich,
  itemClearance,
  onUploadDelta,
  projectId,
  documentId,
  testCaseId,
  testVersion,
  testType,
  tadLinks,
  onTadLinksChange,
  tadRefresh,
  stepRows,
  outline,
  onlyKey,
  onChange,
  children,
}) {
  const parentLinks = useContext(StepLinks)
  const [entries, setEntries] = useState(null)
  const { lang, t } = useLang()
  const en = lang === 'en'
  const formId = useId()
  const phrases = [
    [t('spec.s.none'), noneToReport(language || lang)],
    [t('spec.s.notApplicable'), notApplicable(language || lang)],
  ]
  const hasRawSteps = Boolean(
    (!onChange || savedAttributes?.tad_steprefs) &&
    !stepRows?.some((r) => r.tad_steprefs) &&
    attributes?.tad_steprefs,
  )
  if (!number)
    return (
      <>
        {rich || isTadRich(preconditions) ? (
          <div>
            <span className="block text-xs font-semibold text-ui-text-2">
              {t('tv.preconditions')}
            </span>
            <TadTextEditor
              label={t('tv.preconditions')}
              value={preconditions}
              itemClearance={itemClearance}
              onUploadDelta={onUploadDelta}
              onChange={(value) => onChange('preconditions', value)}
              limit={10000}
            />
          </div>
        ) : (
          <label className="block text-xs font-semibold text-ui-text-2">
            {t('tv.preconditions')}
            <textarea
              className="mt-1 w-full rounded-lg border border-ui-line bg-ui-surface p-2 text-sm font-normal text-ui-text"
              maxLength={10000}
              rows={2}
              value={preconditions ?? ''}
              onChange={(e) => onChange('preconditions', e.target.value)}
            />
          </label>
        )}
        {children}
      </>
    )
  const id = number + '-tad'
  return (
    <div
      className={
        onlyKey
          ? 'min-w-0'
          : onChange
            ? 'divide-y divide-ui-line rounded-xl border border-ui-line bg-ui-surface px-3'
            : 'min-w-0 px-2 pb-2 text-ui-text'
      }
      data-testid={onlyKey ? 'tad-section-field' : 'tad-sections'}
    >
      {tadSections.map(([key, tr, eng], index) => {
        if (onlyKey && key !== onlyKey) return null
        const titleKey = 'tad_heading_' + (index + 1)
        const defaultTitle = en ? eng : tr
        const title = tadHeadingTitle(attributes, index, lang)
        const value = key === 'preconditions' ? preconditions : attributes?.[key]
        const fieldId = formId + '-' + key
        const showPicker =
          key === 'tad_refs' && projectId && documentId && Boolean(testCaseId || onTadLinksChange)
        const label = number + '.' + (index + 1)
        const heading = (
          <>
            <span className="font-mono text-ui-accent-soft-fg">{label}</span> {en ? eng : tr}
          </>
        )
        const content = (
          <>
            {onlyKey && (
              <label className="flex items-baseline gap-3 text-sm font-bold text-ui-text">
                <span className="shrink-0 tabular-nums text-ui-text-2">{label}</span>
                <input
                  type="text"
                  className="ui-focus min-w-0 flex-1 rounded-lg border border-ui-field bg-ui-surface px-2.5 py-1.5"
                  aria-label={label + ' ' + t('spec.s.heading')}
                  maxLength={500}
                  placeholder={defaultTitle}
                  value={attributes?.[titleKey] ?? defaultTitle}
                  onChange={(e) => onChange(titleKey, e.target.value)}
                />
              </label>
            )}
            {showPicker && (
              <LinkedRequirements
                projectId={projectId}
                documentId={documentId}
                testCaseId={testCaseId}
                testVersion={testVersion}
                testType={testType}
                changes={tadLinks}
                stepRows={hasRawSteps ? undefined : stepRows}
                onEntries={
                  (onChange && stepRows) || outline?.active === 'tad_procedure'
                    ? setEntries
                    : undefined
                }
                onChange={onChange && onTadLinksChange}
                notes={value || ''}
                savedAttributes={savedAttributes}
                onNotesChange={(text) => onChange(key, text)}
                refresh={tadRefresh}
              />
            )}
            {onChange ? (
              <div className="space-y-1.5">
                <div
                  className={
                    onlyKey && !showPicker && String(value ?? '').trim()
                      ? 'sr-only'
                      : 'flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1'
                  }
                >
                  <span
                    className={
                      onlyKey && !showPicker ? 'sr-only' : 'mr-auto text-[13px] font-semibold'
                    }
                  >
                    {showPicker ? (
                      <span className="text-xs text-ui-text-2">{t('spec.s.notes')}</span>
                    ) : (
                      heading
                    )}
                  </span>
                  {!String(value ?? '').trim() && (
                    <div
                      className="flex gap-1"
                      role="group"
                      aria-label={label + ' ' + (en ? eng : tr)}
                    >
                      {phrases.map(([text, phrase]) => (
                        <button
                          type="button"
                          key={text}
                          className="ui-focus rounded-md px-2 py-1 text-xs font-medium text-ui-accent-soft-fg hover:bg-ui-accent-soft"
                          onClick={() => {
                            const field = document.getElementById(fieldId)
                            if (String(value ?? '').trim()) return
                            field?.focus({ preventScroll: true })
                            onChange(key, phrase)
                          }}
                        >
                          {text}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <TadTextEditor
                  id={fieldId}
                  label={
                    label +
                    ' ' +
                    (showPicker ? t('spec.s.notes') : onlyKey ? t('spec.s.text') : title)
                  }
                  testId={id + '-' + key}
                  value={value ?? ''}
                  itemClearance={itemClearance}
                  onUploadDelta={onUploadDelta}
                  onChange={(next) => onChange(key, next)}
                  limit={key === 'preconditions' ? 10000 : 20000}
                />
                {(key === 'tad_refs' || key === 'tad_procedure') && (
                  <p className="text-xs text-ui-text-2">
                    {key === 'tad_refs'
                      ? t('spec.s.optionalNotesExactRequirementCodesFrom')
                      : t('spec.s.optionalInstructionsForTheStepsBelow')}
                  </p>
                )}
              </div>
            ) : (
              value && (
                <div className="text-sm leading-relaxed text-ui-text [overflow-wrap:anywhere]">
                  {key === 'tad_refs' && (
                    <span className="block text-xs font-semibold">{t('spec.s.notes')}</span>
                  )}
                  <TadText value={value} />
                </div>
              )
            )}
            {key === 'tad_refs' && attributes?.tad_addressed && (
              <p className="whitespace-pre-wrap text-xs text-ui-text-2 [overflow-wrap:anywhere]">
                <span className="block font-semibold">{t('spec.s.sourceRequirementIds')}</span>
                {attributes.tad_addressed}
              </p>
            )}
            {key === 'tad_procedure' && (
              <>
                {hasRawSteps && onChange && (
                  <p role="alert" className="text-xs text-ui-warn">
                    {t('spec.s.unrecognizedStepReferencesPreservedReviewThe')}
                  </p>
                )}
                <StepLinks.Provider
                  value={
                    !hasRawSteps && stepRows && onTadLinksChange
                      ? {
                          entries: onlyKey ? parentLinks?.entries : entries,
                          changes: tadLinks,
                          onLinks: onTadLinksChange,
                        }
                      : null
                  }
                >
                  {children}
                </StepLinks.Provider>
                {['tad_groups', 'tad_steprefs'].map(
                  (k, i) =>
                    (k !== 'tad_steprefs' || hasRawSteps) &&
                    attributes?.[k] && (
                      <details key={k} className="text-xs text-ui-text-2">
                        <summary className="cursor-pointer">
                          {i
                            ? t('spec.s.requirementsThatCouldNotBeMatched')
                            : t('spec.s.sourceStepGroups')}
                        </summary>
                        <p className="whitespace-pre-wrap">{attributes[k]}</p>
                      </details>
                    ),
                )}
              </>
            )}
          </>
        )
        if (outline)
          return (
            <DocumentSection
              key={key}
              outline={outline}
              sectionKey={key}
              label={label}
              title={title}
              fieldId={fieldId}
              entries={entries}
            >
              {content}
            </DocumentSection>
          )
        return (
          <section
            key={key}
            className={
              onlyKey ? 'space-y-1.5' : onChange ? 'space-y-1.5 py-2.5' : 'min-w-0 space-y-2 pt-4'
            }
            aria-labelledby={onChange ? undefined : fieldId}
          >
            {!onChange ? (
              <h4
                id={fieldId}
                className="flex items-baseline gap-3 text-[14px] font-bold leading-snug text-ui-text sm:pl-7 [overflow-wrap:anywhere] [break-after:avoid]"
              >
                <span className="shrink-0 tabular-nums text-ui-text-2">{label}</span>
                <span>{title}</span>
              </h4>
            ) : (
              !onlyKey && showPicker && <h4 className="text-[13px] font-semibold">{heading}</h4>
            )}
            {content}
          </section>
        )
      })}
    </div>
  )
}
