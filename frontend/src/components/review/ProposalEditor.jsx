// ============================================================================
//  ProposalEditor.jsx — "Değişiklik öner" ve "Değiştirerek kabul et" düzenleyicisi.
//   create : alan seçilir, mevcut değerle önceden dolu düzenleyici + zorunlu gerekçe.
//   partial: önerilen değerle dolu düzenleyici; kayda FİİLEN yazılacak değer burada
//            düzenlenir (yanında güncel değer), gerekçe zorunlu.
//  Zengin metin alanlarında RichTextEditor (sunucu temizler), düz alanlarda tek satır.
// ============================================================================
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Modal from '../common/Modal.jsx'
import RichTextEditor from '../common/RichTextEditor.jsx'
import { Button, Field, Input, Select } from '../ui/index.js'
import { useLang } from '../../context/LanguageContext.jsx'
import {
  createProposal,
  discussionErrorText,
  partialProposal,
  proposalFieldsFor,
} from '../../services/discussionService.js'
import { htmlToPlainText } from './anchor.js'
import { isInvalidCellValue } from '../../utils/cellEdit.js'
import PlannedMethodsField from '../spec/PlannedMethodsField.jsx'
import { TadTextEditor } from '../spec/TadText.jsx'
import { isTadField, isTadRich, tadSummary } from '../spec/tadText.js'
import {
  canonicalPlannedMethods,
  plannedMethodOptions,
  plannedMethodsLabel,
} from '../../utils/plannedMethods.js'
import Redline from './Redline.jsx'
import ChangeLinkField, { NO_CR, withCrBody } from '../changes/ChangeLinkField.jsx'
import useChangeRequired from '../changes/useChangeRequired.jsx'
import { wordDiff } from './wordDiff.js'

const TMETHODS = ['Test', 'Analysis', 'Demonstration', 'Inspection']

/** Öğedeki alanın saklama biçimindeki değeri. */
export function currentFieldValue(entityType, row, field) {
  if (!row) return ''
  if (field.startsWith('attributes.')) {
    const v = row.attributes?.[field.slice(11)]
    return v == null ? '' : String(v)
  }
  if (field === PLANNED_FIELD) return canonicalPlannedMethods(row[field])
  return row[field] == null ? '' : String(row[field])
}

const PLANNED_FIELD = 'plannedVerificationMethod'
const isAttribute = (field) => field.startsWith('attributes.')
// Plain text fields: "P<Pmax" is text, not the start of a tag.
const LITERAL_FIELDS = new Set(['title', 'heading', 'preconditions', 'clauseNo', PLANNED_FIELD])

/** Stored proposals keep attribute values as JSON text. Editors and summaries need the value. */
function storedValue(field, value) {
  if (!isAttribute(field) || typeof value !== 'string') return value
  try {
    const parsed = JSON.parse(value)
    if (parsed === null) return ''
    return typeof parsed === 'object' ? value : parsed
  } catch {
    return value
  }
}

/** Test fields whose text may carry formatting. Plain values stay literal in the same editor. */
const isTestText = (entityType, field) =>
  entityType === 'testcase' &&
  (field === 'preconditions' || (isAttribute(field) && isTadField(field.slice(11))))

/** Öneri değerinin okunur metni: planlanan yöntem dile göre kodlarla ("T, G"), diğerleri düz metin. */
export const proposalValueText = (field, value, lang) => {
  if (field === PLANNED_FIELD) return plannedMethodsLabel(value, lang, { short: true })
  const stored = storedValue(field, value)
  if (isTadRich(stored)) return tadSummary(stored)
  return isAttribute(field) || LITERAL_FIELDS.has(field)
    ? String(stored ?? '')
    : htmlToPlainText(stored)
}

/** "3,5" is a number, an empty box clears the field, anything else is not a number. */
function numberValue(text) {
  const s = String(text ?? '').trim()
  return s === '' ? null : Number(s.replace(',', '.'))
}

const norm = (s) => String(s ?? '').trim()

export default function ProposalEditor({
  open,
  onClose,
  projectId,
  entityType,
  entityId,
  row,
  nodeKind,
  initialField = null,
  proposal = null, // verilirse "değiştirerek kabul"
  anchorQuote = null,
  findingText = '',
  methodLabels = {},
  onDone,
  expectedActorId,
  // Bulgu akışı: verilirse öneri API'ye gönderilmez; { field, proposedValue, rationale, baseVersion }
  // bulguya iliştirilmek üzere `collect` ile döner.
  collect = null,
}) {
  const { t, lang } = useLang()
  const partial = Boolean(proposal)
  // Değiştirerek kabul: öğeye yazılan sürüm isteğe bağlı bir değişiklik talebine bağlanır (12 §5.7).
  const [cr, setCr] = useState(NO_CR)
  const { guard, dialog: crDialog } = useChangeRequired({ projectId, entityType, entityId })
  const fields = useMemo(() => {
    const base = proposalFieldsFor(entityType, { nodeKind })
    const attrs = Object.keys(row?.attributes || {})
      .filter(
        (k) => !['priority', 'dal_level'].includes(k) && typeof row.attributes[k] !== 'object',
      )
      .map((k) => ({ field: `attributes.${k}`, kind: 'attr' }))
    return [...base, ...attrs]
  }, [entityType, nodeKind, row])
  const [field, setField] = useState(initialField || fields[0]?.field || '')
  const kind = fields.find((f) => f.field === field)?.kind || 'text'
  const baseValue = partial
    ? storedValue(proposal.field, proposal.baseValue)
    : currentFieldValue(entityType, row, field)
  const suggested = partial ? storedValue(proposal.field, proposal.proposedValue) : null
  const [value, setValue] = useState('')
  const [rationale, setRationale] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const request = useRef(null)
  useLayoutEffect(
    () => () => {
      request.current?.abort()
      request.current = null
    },
    [open, projectId, entityType, entityId, proposal?.id, expectedActorId],
  )

  useEffect(() => {
    if (!open) return
    const f = partial ? proposal.field : initialField || fields[0]?.field || ''
    setField(f)
    setCr(NO_CR)
    setValue(
      partial
        ? String(storedValue(f, proposal.proposedValue) ?? '')
        : currentFieldValue(entityType, row, f),
    )
    setRationale('')
    setErr('')
    setBusy(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, proposal?.id, initialField, expectedActorId])

  const changeField = (f) => {
    setField(f)
    setValue(currentFieldValue(entityType, row, f))
  }
  const k = partial ? fields.find((x) => x.field === proposal.field)?.kind || 'text' : kind
  const name = partial ? proposal.field : field
  const testText = isTestText(entityType, name)
  const plain = (v) => {
    if (testText) return tadSummary(v)
    return isAttribute(name) || LITERAL_FIELDS.has(name) ? String(v ?? '') : htmlToPlainText(v)
  }
  const limit = isAttribute(name) ? 20000 : 10000
  const tooLong = testText && String(value ?? '').length > limit
  const asNumber =
    k === 'attr' &&
    !testText &&
    typeof (partial ? baseValue : row?.attributes?.[name.slice(11)]) === 'number'
  const unchanged = norm(value) === norm(partial ? suggested : baseValue)
  const sent = asNumber ? numberValue(value) : value
  const canSend =
    !tooLong &&
    norm(rationale).length >= 3 &&
    (partial ? true : !unchanged && (k === 'method' || norm(value) !== '' || k === 'attr'))

  const submit = async () => {
    if (!canSend || busy || request.current) return
    // JSON would turn NaN into null and silently clear the field.
    if (isInvalidCellValue(sent)) {
      setErr(t('cell.invalidNumber'))
      return
    }
    const controller = expectedActorId == null || collect ? null : new AbortController()
    request.current = controller
    const config = controller ? [{ signal: controller.signal, expectedActorId }] : []
    setBusy(true)
    setErr('')
    try {
      let res
      if (collect) {
        collect({
          field,
          proposedValue: sent,
          rationale: rationale.trim(),
          baseVersion: row?.version,
        })
        onClose()
        return
      }
      if (partial) {
        res = await guard(
          (c) =>
            partialProposal(
              projectId,
              proposal.id,
              withCrBody({ appliedValue: sent, reason: rationale.trim() }, c),
              ...config,
            ),
          cr,
        )
      } else {
        res = await createProposal(
          projectId,
          {
            entityType,
            entityId,
            field,
            proposedValue: sent,
            rationale: rationale.trim(),
            baseVersion: row?.version,
          },
          ...config,
        )
      }
      if (controller?.signal.aborted) return
      onDone?.(res)
      onClose()
    } catch (e) {
      if (controller?.signal.aborted) return
      if (!e?.actorChanged) setErr(discussionErrorText(e, t))
      setBusy(false)
    } finally {
      if (request.current === controller) request.current = null
    }
  }

  const control = (() => {
    if (testText)
      return (
        <TadTextEditor
          testId="proposal-value"
          label={t('review.proposal.valueAria')}
          value={String(value ?? '')}
          onChange={setValue}
          itemClearance={row?.clearanceLevel}
          limit={limit}
        />
      )
    if (k === 'html')
      return (
        <RichTextEditor
          value={value}
          onChange={setValue}
          minHeight={140}
          ariaLabel={t('review.proposal.valueAria')}
          quality={
            (partial ? proposal.field : field) === 'description' &&
            (entityType === 'requirement' || entityType === 'testcase')
              ? { itemType: row?.type, entityType, entityId }
              : null
          }
        />
      )
    if (k === 'method')
      // Bir ya da birkaç yöntem; hiçbiri seçili değilse öneri alanı temizler ('' = boş).
      return (
        <PlannedMethodsField
          value={value}
          onChange={setValue}
          methods={plannedMethodOptions(lang).map((m) => ({
            ...m,
            label: methodLabels[m.key] || m.label,
          }))}
          testId="proposal-method"
        />
      )
    if (k === 'tmethod') {
      const list = TMETHODS
      return (
        <Select
          value={value}
          onChange={(e) => setValue(e.target.value)}
          data-testid="proposal-method"
        >
          {list.map((m) => (
            <option key={m} value={m}>
              {methodLabels[m] || m}
            </option>
          ))}
        </Select>
      )
    }
    return (
      <Input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        maxLength={500}
        data-testid="proposal-value"
      />
    )
  })()

  return (
    <Modal
      persistent
      open={open}
      onClose={busy ? () => {} : onClose}
      title={partial ? t('review.proposal.partial.title') : t('review.proposal.new')}
      subtitle={partial ? proposal.code : undefined}
      maxWidth="max-w-2xl"
      footer={
        <>
          <Button
            variant="primary"
            onClick={submit}
            disabled={!canSend || busy}
            loading={busy}
            data-testid="proposal-submit"
          >
            {partial ? t('review.proposal.partial.submit') : t('review.proposal.submit')}
          </Button>
          <Button onClick={onClose} disabled={busy}>
            {t('form.cancel')}
          </Button>
        </>
      }
    >
      <div className="space-y-3" data-testid="proposal-editor">
        {anchorQuote && (
          <p className="rounded border-l-2 border-ui-warn bg-ui-warn-bg/60 px-2 py-1 text-xs italic">
            “{anchorQuote}”
          </p>
        )}
        {findingText && <p className="text-[13px] text-ui-text-2">{findingText}</p>}
        {!partial && fields.length > 1 && (
          <Field label={t('review.proposal.field')}>
            <Select
              value={field}
              onChange={(e) => changeField(e.target.value)}
              data-testid="proposal-field"
            >
              {fields.map((f) => (
                <option key={f.field} value={f.field}>
                  {t(
                    `review.proposal.field.${f.field.startsWith('attributes.') ? 'attr' : f.field}`,
                    {
                      key: f.field.slice(11),
                    },
                  )}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <div>
          <div className="mb-1 text-xs font-semibold text-ui-text-2">
            {partial ? t('review.proposal.partial.apply') : t('review.proposal.proposed')}
          </div>
          {control}
          {partial && (
            <p className="mt-1.5 text-xs text-ui-text-3" data-testid="partial-hint">
              {t('review.proposal.partial.hint')}
            </p>
          )}
        </div>
        {(k === 'html' || k === 'text' || testText) && norm(value) !== norm(baseValue) && (
          <div
            className="rounded-md border border-ui-line bg-ui-surface-2 p-2.5"
            data-testid="proposal-preview"
          >
            <div className="mb-1 text-xs font-semibold text-ui-text-2">
              {t('review.proposal.preview')}
            </div>
            <Redline diff={wordDiff(plain(baseValue), plain(value))} compact />
          </div>
        )}
        <details className="rounded-md border border-ui-line bg-ui-surface-2 px-2.5 py-1.5 text-[13px]">
          <summary className="cursor-pointer text-xs font-semibold text-ui-text-2">
            {partial ? t('review.proposal.partial.current') : t('review.proposal.baseValue')}
          </summary>
          <p className="mt-1 whitespace-pre-wrap break-words text-ui-text-2">
            {(k === 'method'
              ? proposalValueText(PLANNED_FIELD, baseValue, lang)
              : plain(baseValue)) || t('review.redline.empty')}
          </p>
        </details>
        <Field
          label={t('review.proposal.rationale')}
          help={t('review.proposal.rationaleHelp')}
          error={undefined}
        >
          <textarea
            value={rationale}
            onChange={(e) => setRationale(e.target.value)}
            rows={3}
            maxLength={2000}
            data-testid="proposal-rationale"
            className="ui-focus w-full rounded-md border border-ui-field bg-ui-surface p-2 text-[13px]"
          />
        </Field>
        {partial && (
          <ChangeLinkField
            hideWhenNone
            projectId={projectId}
            entityType={entityType}
            entityId={entityId}
            value={cr}
            onChange={setCr}
          />
        )}
        {err && (
          <p
            role="alert"
            data-testid="proposal-error"
            className="rounded-md bg-ui-err-bg px-3 py-2 text-[13px] text-ui-err"
          >
            {err}
          </p>
        )}
      </div>
      {crDialog}
    </Modal>
  )
}
