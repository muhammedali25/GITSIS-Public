import { stepCoverage } from './tadSteps.js'
import { appendTadNote } from './tadText.js'
import { useLayoutEffect, useEffect, useId, useMemo, useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import useReadAccessScope from '../../hooks/useReadAccessScope.js'
import { listTadRequirements } from '../../services/tadRequirementsService.js'
import { recordLabel } from '../../utils/format.js'
import {
  findTadRequirements,
  missingTadReason,
  newTadReferenceCodes,
  reconcileTadLinks,
  tadSearchEntry,
  toggleTadRequirement,
  withoutTadCode,
} from './tadRequirements.js'
import { translate } from '../../i18n/translate.js'

const PAGE_SIZE = 50

function RequirementLabel({ row }) {
  return (
    <span className="min-w-0 text-[13px] [overflow-wrap:anywhere]">
      <span className="font-mono font-semibold text-ui-accent-soft-fg">{row.text_id}</span>{' '}
      {recordLabel(row)}
      {row.documentCode && (
        <span className="ml-1 text-xs text-ui-text-3">· {row.documentCode}</span>
      )}
    </span>
  )
}

function matchHint(en, matches, exact, selected) {
  if (!matches.length)
    return translate('spec.s.noMatchingRequirementUseNotesTo', undefined, en ? 'en' : 'tr')
  if (!exact.length)
    return translate('spec.s.noExactMatchSelectARequirement', undefined, en ? 'en' : 'tr')
  if (exact.length > 1)
    return translate('spec.s.severalRequirementsMatchChooseByCode', undefined, en ? 'en' : 'tr')
  const { row, disabled } = exact[0]
  if (selected.has(row.id)) return translate('spec.s.alreadySelected', undefined, en ? 'en' : 'tr')
  if (disabled) return translate('spec.s.thisLinkCannotBeChanged', undefined, en ? 'en' : 'tr')
  return translate('spec.s.pressEnterToSelect', undefined, en ? 'en' : 'tr')
}

export default function TadRequirementPicker(props) {
  const { projectId, documentId, testCaseId, testType, testVersion, refresh } = props
  const { lang } = useLang()
  const access = useReadAccessScope(projectId)
  if (!access.enabled || !documentId || !(testCaseId || testType)) return null
  return (
    <ScopedPicker
      key={JSON.stringify([access.key, documentId, testCaseId, testType, testVersion, refresh])}
      {...props}
      lang={lang}
    />
  )
}

function ScopedPicker({
  lang,
  projectId,
  documentId,
  testCaseId,
  testType,
  testVersion,
  stepRows,
  onEntries,
  changes,
  onChange,
  notes,
  savedAttributes,
  onNotesChange,
}) {
  const en = lang === 'en'
  const { links } = useApp()
  // Link Center updates the app collection. Use its IDs only to invalidate the
  // scoped server list, never as a replacement for the editor's pending delta.
  const editable = Boolean(onChange)
  const linkKey = useMemo(() => {
    if (!testCaseId) return null
    return JSON.stringify(
      (links ?? [])
        .filter((link) => link.toId === testCaseId)
        .map((link) => link.id)
        .sort(),
    )
  }, [links, testCaseId])
  const [attempt, setAttempt] = useState(0)
  const [response, setResponse] = useState(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    const params = { documentId, testCaseId, testType, lang }
    // Keep Choices mounted during a background read. Only a successful result
    // can reconcile the latest edits, including edits made while waiting.
    if (!editable) setResponse(null)
    setFailed(false)
    const fail = (error) => {
      if (controller.signal.aborted) return
      if ([401, 403, 404].includes(error?.status)) setResponse(null)
      setFailed(true)
    }
    listTadRequirements(projectId, params, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        if (!Array.isArray(result?.requirements)) return fail()
        setResponse(result)
      })
      .catch(fail)
    return () => controller.abort()
  }, [projectId, documentId, testCaseId, testType, lang, attempt, linkKey, editable])

  useLayoutEffect(() => {
    if (!onEntries) return
    if (!failed && response && (testVersion == null || testVersion === response.testVersion))
      onEntries(response.requirements.map(tadSearchEntry))
    return () => onEntries(null)
  }, [failed, response, onEntries, testVersion])

  const error = failed && (
    <p role="alert" className="text-xs text-ui-warn">
      {translate('spec.s.couldNotLoadRequirementLinks', undefined, en ? 'en' : 'tr')}{' '}
      <button
        type="button"
        className="ui-focus font-semibold underline"
        onClick={() => setAttempt((n) => n + 1)}
      >
        {translate('spec.s.retry', undefined, en ? 'en' : 'tr')}
      </button>
    </p>
  )
  if (!response) {
    if (error) return error
    return (
      <p role="status" className="text-xs text-ui-text-2">
        {translate('spec.s.loadingRequirements', undefined, en ? 'en' : 'tr')}
      </p>
    )
  }
  const rows = response.requirements
  if (!onChange) {
    const linked = rows.filter((row) => row.linked)
    const coverage = stepCoverage(stepRows)
    return linked.length ? (
      <ul aria-label={translate('spec.s.linkedRequirements', undefined, en ? 'en' : 'tr')}>
        {linked.map((row) => (
          <li key={row.id} className="flex flex-wrap items-baseline gap-x-2">
            <RequirementLabel row={row} />
            {stepRows && !coverage.has(row.text_id) && (
              <span className="text-xs font-semibold text-ui-warn">
                {translate('spec.s.unassignedToAStep', undefined, en ? 'en' : 'tr')}
              </span>
            )}
          </li>
        ))}
      </ul>
    ) : (
      <p className="text-xs text-ui-text-3">
        {translate('spec.s.noVisibleLinks', undefined, en ? 'en' : 'tr')}
      </p>
    )
  }
  return (
    <>
      {error}
      <Choices
        stepRows={stepRows}
        en={en}
        rows={rows}
        onReload={() => setAttempt((n) => n + 1)}
        changes={changes}
        onChange={onChange}
        notes={notes}
        savedAttributes={savedAttributes}
        onNotesChange={onNotesChange}
        stale={testVersion != null && testVersion !== response.testVersion}
      />
    </>
  )
}

function Choices({
  stepRows,
  en,
  rows,
  changes,
  onChange,
  stale,
  notes,
  savedAttributes,
  onNotesChange,
  onReload,
}) {
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [reset, setReset] = useState(false)
  const hintId = useId()
  const reasonId = useId()
  const entries = useMemo(() => {
    const current = rows.filter((row) => row.linked)
    const others = rows.filter((row) => !row.linked)
    return [...current, ...others].map(tadSearchEntry)
  }, [rows])

  const reconciled = useMemo(() => reconcileTadLinks(changes, rows), [changes, rows])
  useEffect(() => {
    if (reconciled !== changes) {
      setReset(true)
      onChange(reconciled)
    }
  }, [reconciled, changes, onChange])

  const typed = newTadReferenceCodes(notes, savedAttributes)
  const fromNotes = new Set()
  const removed = new Set(changes?.remove?.map((r) => r.linkId))
  const selected = new Set(changes?.add.map((a) => a.requirementId))
  for (const row of rows) {
    if (row.linked && !removed.has(row.linkId)) selected.add(row.id)
    if (typed.delete(row.text_id) && row.canAdd) {
      fromNotes.add(row.text_id)
      selected.add(row.id)
    }
  }
  const coverage = stepCoverage(stepRows)
  const missing = stepRows ? rows.filter((r) => selected.has(r.id) && !coverage.has(r.text_id)) : []
  const unresolved = [...typed].filter((s) => /\p{L}/u.test(s) && /[-_.]/.test(s) && /\d/.test(s))
  const { matches, exact } = findTadRequirements(entries, query)
  const visible = matches.filter(({ row }, i) => i < limit || selected.has(row.id) || row.linked)
  const changeQuery = (next) => {
    setQuery(next)
    setLimit(PAGE_SIZE)
  }
  const toggle = (row, checked) => {
    if (!checked && fromNotes.has(row.text_id)) onNotesChange(withoutTadCode(notes, row.text_id))
    onChange(toggleTadRequirement(changes, row, checked))
  }
  const needsReason = missingTadReason(changes)
  const appended = appendTadNote(notes, query.trim())
  return (
    <fieldset className="min-w-0 space-y-1.5" data-testid="tad-requirement-picker">
      <legend className="sr-only">
        {translate('spec.s.requirementLinks', undefined, en ? 'en' : 'tr')}
      </legend>
      {stale && (
        <p role="alert" className="text-xs text-ui-warn">
          {translate('spec.s.theTestChangedReviewTheLatest', undefined, en ? 'en' : 'tr')}
        </p>
      )}
      {reset && (
        <p role="status" className="text-xs text-ui-warn">
          {translate('spec.s.someChoicesChangedOnTheServer', undefined, en ? 'en' : 'tr')}
        </p>
      )}
      {!entries.length && (
        <p className="text-xs text-ui-text-2" role="status">
          {translate('spec.s.youCanSaveWithoutARequirement', undefined, en ? 'en' : 'tr')}{' '}
          <button
            type="button"
            className="ui-focus font-semibold text-ui-accent"
            onClick={onReload}
          >
            {translate('spec.s.refreshList', undefined, en ? 'en' : 'tr')}
          </button>
        </p>
      )}
      <input
        hidden={!entries.length}
        type="search"
        data-testid="tad-requirement-search"
        className="ui-focus w-full rounded-lg border border-ui-field bg-ui-surface-2 px-2.5 py-1.5 text-[13px] text-ui-text"
        aria-label={translate('spec.s.requirementCodeOrName', undefined, en ? 'en' : 'tr')}
        aria-describedby={hintId}
        placeholder={translate('spec.s.enterARequirementCodeOrName', undefined, en ? 'en' : 'tr')}
        value={query}
        onChange={(e) => changeQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape' && query) {
            e.stopPropagation()
            e.preventDefault()
            changeQuery('')
            return
          }
          if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.altKey) return
          e.preventDefault()
          if (exact.length !== 1 || exact[0].disabled || selected.has(exact[0].row.id)) return
          toggle(exact[0].row, true)
          changeQuery('')
        }}
      />
      <p hidden={!entries.length} id={hintId} role="status" className="text-xs text-ui-text-2">
        {query.trim()
          ? matchHint(en, matches, exact, selected)
          : translate(
              'spec.s.selectedSaveToApplyLinkChanges',
              { size: selected.size },
              en ? 'en' : 'tr',
            )}
      </p>
      {entries.length > 0 && query.trim() && !matches.length && appended.length <= 20000 && (
        <button
          type="button"
          className="ui-focus text-xs font-semibold text-ui-accent-soft-fg underline"
          onClick={() => {
            onNotesChange(appended)
            changeQuery('')
          }}
        >
          {translate('spec.s.keepInNotes', undefined, en ? 'en' : 'tr')}
        </button>
      )}
      {visible.length > 0 && (
        <div className="max-h-40 divide-y divide-ui-line overflow-y-auto rounded-lg border border-ui-line">
          {missing.length > 0 && (
            <p role="status" className="px-2.5 py-1.5 text-xs font-semibold text-ui-warn">
              {translate('spec.s.notAssignedToAStep', undefined, en ? 'en' : 'tr')} ·{' '}
              {missing.length} / {selected.size}
            </p>
          )}
          {visible.map(({ row, disabled }) => (
            <label
              key={row.id}
              className={`flex items-start gap-2 px-2.5 py-1.5 ${disabled ? 'text-ui-text-3' : 'cursor-pointer hover:bg-ui-surface-2'}`}
            >
              <input
                type="checkbox"
                data-testid={`tad-requirement-${row.id}`}
                className="mt-0.5 shrink-0"
                disabled={disabled || (selected.has(row.id) && coverage.has(row.text_id))}
                checked={selected.has(row.id)}
                onChange={(e) => toggle(row, e.target.checked)}
              />
              <RequirementLabel row={row} />
              {stepRows &&
                selected.has(row.id) &&
                (coverage.has(row.text_id) ? (
                  <span
                    className="shrink-0 text-xs text-ui-text-2"
                    title={translate('spec.s.uncheckInTheStepFirst', undefined, en ? 'en' : 'tr')}
                  >
                    {translate('spec.s.step', undefined, en ? 'en' : 'tr')}
                    {coverage.get(row.text_id).join(', ')}
                  </span>
                ) : (
                  <span className="text-xs font-semibold text-ui-warn">
                    {translate('spec.s.unassigned', undefined, en ? 'en' : 'tr')}
                  </span>
                ))}
              {removed.has(row.linkId) && (
                <span className="ml-auto text-xs text-ui-warn">
                  {translate('spec.s.willUnlink', undefined, en ? 'en' : 'tr')}
                </span>
              )}
              {disabled && (
                <span className="ml-auto shrink-0 text-xs">
                  {translate('spec.s.readOnly', undefined, en ? 'en' : 'tr')}
                </span>
              )}
            </label>
          ))}
          {visible.length < matches.length && (
            <button
              type="button"
              className="ui-focus w-full py-1 text-xs font-semibold text-ui-accent-soft-fg"
              onClick={() => setLimit((n) => n + PAGE_SIZE)}
            >
              {translate('spec.s.showMore2', undefined, en ? 'en' : 'tr')}
            </button>
          )}
        </div>
      )}
      {fromNotes.size > 0 && (
        <p role="status" className="text-xs text-ui-text-2 [overflow-wrap:anywhere]">
          {translate('spec.s.codesFromNotesWillBeLinked', undefined, en ? 'en' : 'tr')}{' '}
          {[...fromNotes].join(', ')}
        </p>
      )}
      {unresolved.length > 0 && (
        <p role="status" className="text-xs text-ui-warn [overflow-wrap:anywhere]">
          {translate('spec.s.unmatchedCodesWillStayInNotes', undefined, en ? 'en' : 'tr')}{' '}
          {unresolved.join(', ')}
        </p>
      )}
      {removed.size > 0 && (
        <label className="block space-y-1 text-xs text-ui-text-2">
          <span className="font-semibold">
            {translate('spec.s.reasonForUnlinking', undefined, en ? 'en' : 'tr')} ({removed.size})
          </span>
          <input
            type="text"
            data-testid="tad-link-reason"
            required
            aria-invalid={needsReason}
            aria-describedby={reasonId}
            maxLength={500}
            className="ui-focus block w-full rounded-lg border border-ui-field bg-ui-surface-2 px-2.5 py-1.5 text-[13px] text-ui-text"
            value={changes.reason}
            onChange={(e) => onChange({ ...changes, reason: e.target.value })}
          />
          <span id={reasonId} className={needsReason ? 'text-ui-warn' : undefined}>
            {translate('spec.s.enterAtLeast3LettersOr', undefined, en ? 'en' : 'tr')}
          </span>
        </label>
      )}
    </fieldset>
  )
}
