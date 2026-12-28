import { useEffect, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import * as api from '../../services/apiClient.js'
import { transferOwnership } from '../../services/documentApprovalService.js'
import { plainErrorText } from '../../utils/errors.js'
import { emitNotice } from '../../utils/notify.js'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import Modal from '../common/Modal.jsx'
import { Button, Field, Input, Select } from '../ui/index.js'

import { abbreviationKey as keyOf, validExpansion } from './abbreviationTerms.js'
import { translate } from '../../i18n/translate.js'
import { windowTitle } from '../../utils/uiHeading.js'

const defined = (row) => validExpansion(row.term, row.meaning.trim())

function glossaryNotice({ added, matched, conflicts, localOnly, blocked }, t) {
  const parts = [t('spec.s.glossary.saved'), t('spec.s.glossary.added') + ' · ' + added]
  if (matched) parts.push(t('spec.s.glossary.matched') + ' · ' + matched)
  if (conflicts.length)
    parts.push(
      t('spec.s.glossary.kept') +
        ' · ' +
        conflicts.slice(0, 4).join(', ') +
        (conflicts.length > 4 ? ' +' + (conflicts.length - 4) : ''),
    )
  if (localOnly)
    parts.push(
      (blocked === 'permission'
        ? t('spec.s.glossary.noPermission')
        : t('spec.s.glossary.classified')) +
        ' · ' +
        localOnly,
    )
  emitNotice('toast.raw', conflicts.length || localOnly ? 'info' : 'success', {
    text: parts.join('  '),
  })
}

function transferError(error, lang, t) {
  if (error.code === 'FOUR_EYES') return t('bo.err.FOUR_EYES_OWNER')
  if (error.code === 'DOCUMENT_APPROVED') return t('bo.err.DOCUMENT_APPROVED')
  if (error.code === 'INVALID_OWNER')
    return translate('spec.s.chooseAnActiveProjectMemberWho', undefined, lang)
  if (error.code === 'EURO_DRAFT_EXISTS')
    return translate('spec.s.theCurrentOwnerMustSaveAnd', undefined, lang)
  return plainErrorText(error, t)
}

export default function DocumentOwnerTools({ projectId, doc, mode, onBack, onSaved }) {
  const { lang, t } = useLang()
  const { isProjectLead } = useSafeAuth()
  const transfer = mode === 'transfer'
  const url =
    '/projects/' +
    projectId +
    '/spec-documents/' +
    encodeURIComponent(doc.id) +
    (transfer ? '/owner-candidates?detail=1' : '/abbreviations')
  const [data, setData] = useState(null)
  const [owner, setOwner] = useState('')
  const [rows, setRows] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [dirty, setDirty] = useState(false)
  const firstMissing = useRef(null)
  const scope = useRef(null)
  const locale = useRef({ lang, t })
  locale.current = { lang, t }
  useEffect(() => {
    const ctrl = new AbortController()
    scope.current = ctrl
    api
      .get(url, {}, { signal: ctrl.signal })
      .then((result) => {
        if (ctrl.signal.aborted) return
        setData(result)
        if (transfer) return
        const pending = new Map(
          result.candidates.map((r) => [r.term, { ...r, meaning: r.glossaryMeaning || '' }]),
        )
        for (const entry of result.entries)
          pending.set(entry.term, { ...pending.get(entry.term), ...entry, saved: true })
        setRows(
          [...pending.values()].sort((a, b) => a.term.localeCompare(b.term, locale.current.lang)),
        )
      })
      .catch((e) => {
        if (ctrl.signal.aborted) return
        const { lang, t } = locale.current
        setError(transfer ? transferError(e, lang, t) : e.message || String(e))
      })
    return () => ctrl.abort()
  }, [url, transfer])
  const people = (transfer && data?.candidates) || []
  const candidate = people.find((person) => person.id === owner && !person.conflict)
  const entries = rows
    .filter((r) => r.meaning.trim())
    .map((r) => ({ term: r.term.trim(), meaning: r.meaning.trim() }))
  const duplicate = new Set(entries.map((r) => keyOf(r.term))).size !== entries.length
  const invalid =
    duplicate ||
    entries.some((r) => !/^[\p{L}\p{N}][\p{L}\p{N}+._&/-]{0,31}$/u.test(r.term) || !defined(r)) ||
    rows.some((r) => r.manual && r.term.trim() && !r.meaning.trim())
  const cleared = rows.some((r) => r.saved && !r.meaning.trim())
  const missing = rows.filter((r) => r.count && !defined(r))
  const save = async () => {
    if (busy || (!transfer && invalid)) return
    if ((transfer || cleared) && !confirm) {
      setConfirm(true)
      return
    }
    setBusy(true)
    setError('')
    const request = scope.current
    try {
      if (transfer) {
        await transferOwnership(projectId, doc.id, candidate.id)
        if (!request.signal.aborted) onSaved?.()
      } else {
        const knownTerms = rows.filter((r) => r.inGlossary && defined(r)).map((r) => r.term)
        const { glossary } = await api.put(url, {
          entries,
          stamp: data.stamp,
          ...(knownTerms.length ? { knownTerms } : {}),
        })
        if (request.signal.aborted) return
        if (glossary) glossaryNotice(glossary, t)
        onSaved?.(glossary)
      }
    } catch (e) {
      if (request.signal.aborted) return
      if ([403, 404].includes(e.status)) {
        setData(null)
        setOwner('')
        setRows([])
        setDirty(false)
      }
      setError(
        transfer
          ? transferError(e, lang, t)
          : ['VERSION_CONFLICT', 'GLOSSARY_CHANGED'].includes(e.code)
            ? t('spec.s.theDocumentOrGlossaryChangedYour')
            : e.message || String(e),
      )
      setBusy(false)
      setConfirm(false)
    }
  }
  const edit = (i, key, value) => {
    setDirty(true)
    setConfirm(false)
    setRows((old) => old.map((r, index) => (index === i ? { ...r, [key]: value } : r)))
  }
  return (
    <Modal
      open
      persistent
      dirty={dirty || busy}
      onClose={busy ? () => {} : onBack}
      title={windowTitle(transfer ? t('spec.s.transferOwnership') : t('spec.s.abbreviations'))}
      maxWidth={transfer ? 'max-w-md' : 'max-w-2xl'}
      subtitle={doc.code + ' · ' + doc.title}
      footer={
        <>
          <Button
            variant="primary"
            loading={busy}
            onClick={save}
            disabled={
              !data || busy || (transfer ? !candidate : invalid || (!entries.length && !cleared))
            }
          >
            {transfer
              ? confirm
                ? t('spec.s.confirmTransfer')
                : t('spec.s.continue')
              : confirm
                ? t('spec.s.confirmRemoval')
                : t('spec.s.save')}
          </Button>
          <Button disabled={busy} onClick={onBack}>
            {t('spec.s.back')}
          </Button>
        </>
      }
    >
      {error && (
        <p role="alert" className="mb-2 text-sm text-ui-err">
          {error}
        </p>
      )}
      {!data && !error && <p role="status">{t('spec.s.loading')}</p>}
      {data && transfer && (
        <div className="space-y-3 text-sm">
          <Field label={t('spec.s.newDocumentOwner')}>
            <Select
              value={owner}
              disabled={busy}
              onChange={(e) => {
                setOwner(e.target.value)
                setConfirm(false)
              }}
            >
              <option value="">{t('spec.s.selectAProjectMember')}</option>
              {people.map((person) => (
                <option key={person.id} value={person.id} disabled={!!person.conflict}>
                  {person.name}
                  {person.reader && t('spec.s.reader')}
                  {person.conflict === 'FOUR_EYES'
                    ? t('spec.s.approver')
                    : person.conflict
                      ? t('spec.s.reviewerOrController')
                      : ''}
                </option>
              ))}
            </Select>
          </Field>
          {data.unavailable > 0 && (
            <p className="text-ui-text-2">
              {t('spec.s.unavailableMembers', { n: data.unavailable })}
            </p>
          )}
          {candidate && (
            <div
              role={confirm ? 'alert' : 'status'}
              className="space-y-2 rounded-lg bg-ui-surface-2 p-3"
              data-testid="transfer-effect"
            >
              {candidate.reader && (
                <p>{t('spec.s.isAReaderInThisProject', { name: candidate.name })}</p>
              )}
              <p className="font-semibold">
                {t('spec.s.willManageTheDocumentAndIts', { name: candidate.name })}
                {!isProjectLead && t('spec.s.youWillNoLongerBeAble')}
              </p>
              <p>
                {isProjectLead
                  ? t('spec.s.toUndoTransferAgain')
                  : t('spec.s.toUndoThisMustTransferIt', { name: candidate.name })}
              </p>
            </div>
          )}
        </div>
      )}
      {data && !transfer && (
        <div className="space-y-3 text-sm" data-unsaved-draft={dirty || busy ? 'true' : undefined}>
          <p className="text-ui-text-2">
            {data.glossaryBlocked
              ? data.glossaryBlocked === 'permission'
                ? t('spec.s.youCannotWriteToTheProject')
                : t('spec.s.classificationLimitsTheseDefinitionsToThis')
              : t('spec.s.savingAddsNewAbbreviationsToThe')}
          </p>
          {data.matchedTerms?.length > 0 && (
            <details>
              <summary className="cursor-pointer font-semibold">
                {t('spec.s.otherGlossaryTermsUsed')} · {data.matchedTerms.length}
              </summary>
              <ul className="max-h-36 overflow-y-auto break-words text-ui-text-2">
                {data.matchedTerms.map(({ term, count, definition }) => (
                  <li key={term}>
                    {term} ×{count}
                    {definition && ' · ' + definition}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {!data.native && rows.length > 0 && (
            <p className="text-xs text-ui-text-2">
              {t('spec.s.saveDefinitionsForAllAbbreviationsUsed')}
            </p>
          )}
          {data.native && (
            <p className="rounded-lg bg-ui-surface-2 p-2">
              {t('spec.s.definitionsAreStoredAlongsideTheFile')}
            </p>
          )}
          <div className="flex items-center justify-between text-xs font-semibold text-ui-text-2">
            <span>
              {t('spec.s.defined')} · {entries.filter(defined).length} / {rows.length}
              {missing.length > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  className="ui-focus ml-2 text-ui-warn underline"
                  title={t('spec.s.goToFirstMissingDefinition')}
                  onClick={() => firstMissing.current?.focus()}
                >
                  {t('spec.s.missingDefinitions')} · {missing.length}
                </button>
              )}
            </span>
            <Button
              size="sm"
              disabled={rows.length >= 500 || busy}
              onClick={() => setRows((prev) => [{ term: '', meaning: '', manual: true }, ...prev])}
            >
              {t('spec.s.addAbbreviation')}
            </Button>
          </div>
          {!rows.length && <p>{t('spec.s.noAbbreviationsFound')}</p>}
          {invalid && (
            <p role="alert" className="text-ui-err">
              {duplicate
                ? t('spec.s.enterEachAbbreviationOnlyOnce')
                : t('spec.s.checkTheAbbreviationAndDefinitionComplete')}
            </p>
          )}
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[minmax(7rem,26%)_1fr] items-center gap-2">
              {r.manual ? (
                <Input
                  aria-label={t('spec.s.abbreviation')}
                  value={r.term}
                  maxLength={32}
                  disabled={busy}
                  onChange={(e) => edit(i, 'term', e.target.value)}
                />
              ) : (
                <span className="break-words font-mono font-semibold">
                  {r.term} <small className="text-ui-text-2">{r.count ? '×' + r.count : ''}</small>
                </span>
              )}
              <div className="min-w-0">
                <Input
                  ref={r === missing[0] ? firstMissing : undefined}
                  aria-label={r.term + ' ' + t('spec.s.definition')}
                  placeholder={t('spec.s.enterTheDefinition')}
                  value={r.meaning}
                  disabled={busy}
                  maxLength={300}
                  onChange={(e) => edit(i, 'meaning', e.target.value)}
                />
                <div className="mt-1 flex flex-wrap gap-2 text-xs text-ui-text-2">
                  {!defined(r) ? (
                    r.count ? (
                      <span className="text-ui-warn">
                        {r.ambiguous
                          ? t('spec.s.multipleGlossaryDefinitions')
                          : t('spec.s.missingDefinition')}
                      </span>
                    ) : null
                  ) : r.glossaryMeaning === r.meaning ? (
                    t('spec.s.projectGlossary')
                  ) : r.inGlossary || r.glossaryMeaning || r.ambiguous ? (
                    t('spec.s.documentOnlyGlossaryUnchanged')
                  ) : !data.glossaryBlocked && r.manual ? (
                    t('spec.s.addedIfMissingFromGlossary')
                  ) : !data.glossaryBlocked ? (
                    t('spec.s.willBeAddedToGlossary')
                  ) : (
                    t('spec.s.documentSpecific')
                  )}
                  {r.glossaryMeaning && r.meaning !== r.glossaryMeaning && (
                    <button
                      type="button"
                      className="ui-focus text-ui-accent-soft-fg hover:underline"
                      disabled={busy}
                      onClick={() => edit(i, 'meaning', r.glossaryMeaning)}
                    >
                      {t('spec.s.useGlossaryDefinition')} · {r.glossaryMeaning}
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
          {data.native && entries.length > 0 && (
            <textarea
              className="w-full rounded border border-ui-line bg-ui-surface-2 p-2"
              aria-label={t('spec.s.copyableList')}
              readOnly
              onFocus={(e) => e.target.select()}
              value={entries.map((r) => r.term + '\t' + r.meaning).join('\n')}
            />
          )}
          {cleared && (
            <p role="alert" className="text-ui-warn">
              {t('spec.s.previouslySavedDefinitionsYouClearedWill')}
            </p>
          )}
        </div>
      )}
    </Modal>
  )
}
