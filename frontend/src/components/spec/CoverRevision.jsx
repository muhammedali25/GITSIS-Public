import { useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { getDocDiff } from '../../services/docBaselineService.js'
import { Button, Field } from '../ui/index.js'
import { translate } from '../../i18n/translate.js'

const itemLabels = ['heading', 'text', 'clause', 'requirement', 'testcase']
const groups = ['documents', 'nodes', 'items', 'attributes', 'links', 'approval', 'compliance']
const actions = ['added', 'removed', 'moved', 'changed']
const count = (n) => Number.isSafeInteger(n) && n >= 0

// The comparison can span several pages. Do not infer totals from the first
// page or copy previous titles, identities or decision text into a new cover.
function describeDiff(data, documentId, lang) {
  if (
    data?.documentId !== documentId ||
    !data.from?.baselineId ||
    data.from.partial ||
    data.to?.live !== true ||
    data.to.partial !== false ||
    !data.summary ||
    // These totals say nothing about what changed inside the file.
    ['sameText', 'spreadsheet', 'unavailable'].includes(data.officeContent)
  )
    return null
  const lines = []
  for (const group of groups) {
    const totals = data.summary[group]
    if (!totals) continue
    const changes = []
    for (const key of actions) {
      if (!Object.hasOwn(totals, key)) continue
      if (!count(totals[key])) return null
      if (totals[key])
        changes.push(totals[key] + ' ' + translate(`spec.s.cover.action.${key}`, undefined, lang))
    }
    if (changes.length)
      lines.push(
        translate(`spec.s.cover.group.${group}`, undefined, lang) +
          ' — ' +
          changes.join(', ') +
          '.',
      )
  }
  if (!lines.length) return ''
  return [translate('spec.s.changesSinceTheLastBaseline', undefined, lang), ...lines].join('\n')
}

export function SavedContent({ saved }) {
  const { t } = useLang()
  if (!saved?.counts) return null
  const { counts, status } = saved
  const approval = counts.approval ?? {}
  return (
    <section className="space-y-1 text-xs" data-testid="cover-saved-content">
      <h3 className="font-semibold text-ui-text">
        {t('spec.s.savedContent')}
        {['draft', 'in_review', 'approved', 'obsolete'].includes(status) &&
          ' · ' + t(status === 'in_review' ? 'ov50.relations.inReview' : 'spec.status.' + status)}
      </h3>
      <p>
        {itemLabels
          .filter((key) => count(counts[key]))
          .map((key) => t(`spec.s.cover.kind.${key}`) + ' ' + counts[key])
          .join(' · ')}
      </p>
      {counts.requirement + counts.testcase > 0 && (
        <p>
          {t('spec.s.requirementAndTestCaseApprovals')} ·{' '}
          {['Approved', 'Pending', 'Rejected', 'unknown']
            .filter((key) => count(approval[key]) && approval[key] > 0)
            .map(
              (key) =>
                (key === 'unknown' ? t('spec.s.unspecified') : t('val.approval.' + key)) +
                ' ' +
                approval[key],
            )
            .join(' · ')}
        </p>
      )}
    </section>
  )
}

export function RevisionSummary({ projectId, documentId, language, value, onChange, canEdit }) {
  const { t } = useLang()
  const [result, setResult] = useState(null)
  const input = useRef(null)
  const compare = async () => {
    if (!canEdit || result?.busy) return
    setResult({ busy: true })
    try {
      const diff = await getDocDiff(projectId, documentId, { to: 'live', limit: 1 })
      const text = describeDiff(diff, documentId, language === 'en' ? 'en' : 'tr')
      setResult(
        text ? { text } : { reason: text === '' && diff.identical ? 'same' : 'unavailable' },
      )
    } catch (err) {
      setResult({ reason: err?.code === 'NO_BASELINE' ? 'first' : 'unavailable' })
    }
  }
  const messages = {
    same: t('spec.s.noRecordedDifferences'),
    first: t('spec.s.noBaselineToCompareYetYou'),
    unavailable: t('spec.s.aCompleteComparisonIsUnavailableYou'),
  }
  return (
    <div className="space-y-2 sm:col-span-2">
      <Field label={t('spec.s.changeSummary')} help={t('spec.s.optionalNoteForThisVersionDates')}>
        <textarea
          ref={input}
          className="ui-focus w-full rounded-md border border-ui-line bg-ui-surface p-2"
          rows={3}
          maxLength={1000}
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value)}
        />
      </Field>
      {canEdit && (
        <>
          <Button type="button" disabled={result?.busy} onClick={compare}>
            {t('spec.s.suggestFromSavedChanges')}
          </Button>
          <div role="status" className="text-xs">
            {result?.busy && t('spec.s.comparing')}
            {result?.reason && messages[result.reason]}
            {result?.text && (
              <div className="space-y-2 rounded border border-ui-line p-2">
                <p className="whitespace-pre-wrap" lang={language}>
                  {result.text}
                </p>
                <Button
                  type="button"
                  onClick={() => {
                    onChange(result.text)
                    setResult(null)
                    input.current?.focus()
                  }}
                >
                  {value?.trim()
                    ? t('spec.s.replaceSummaryWithSuggestion')
                    : t('spec.s.useSuggestion')}
                </Button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
