// ============================================================================
//  BulkLinkModal.jsx  —  Secilen tum satirlari TEK bir hedefe zincirleyen modal.
//  Hedef adaylari, sayfanin hiyerarsi kuralindan turetilir:
//    * requirement  -> Satisfies:  secili alt gereksinimler -> tek UST gereksinim
//    * test         -> Verifies:   secili testler -> tek gereksinim (durum zorunlu)
//    * glossary     -> Assigned To: secili terimler -> tek gereksinim
//  Depolama yonu backend'de tektir: fromId = hedef, toId = her kaynak.
// ============================================================================
import { useMemo, useState, useEffect } from 'react'
import Modal from './Modal.jsx'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { LINK_TYPE } from '../../utils/constants.js'
import { getModel } from '../../utils/dataModelStore.js'
import useDataModel from '../../hooks/useDataModel.js'
import { linkRule, parentRule } from '../../utils/targetRules.js'
import TargetRuleHint from './TargetRuleHint.jsx'
import { getDisplayLabel } from '../../utils/format.js'
import { emitNotice } from '../../utils/notify.js'
import { IconLink } from './Icons.jsx'
import { reasonText } from '../links/LinkDropDialog.jsx'

const KNOWN_SKIP_REASONS = ['duplicate', 'already_linked', 'self']

/** skipped[{ id, reason }] -> { duplicate, already_linked, self, other } sayilari. */
export function summarizeSkipped(skipped) {
  const out = { duplicate: 0, already_linked: 0, self: 0, other: 0 }
  for (const s of Array.isArray(skipped) ? skipped : []) {
    out[KNOWN_SKIP_REASONS.includes(s?.reason) ? s.reason : 'other'] += 1
  }
  return out
}

/** Atlanan kayitlari "2 zaten bagli, 1 yinelenen" biciminde okunur metne cevirir. */
function skippedText(skipped, t) {
  const c = summarizeSkipped(skipped)
  // Sunucunun bildirdigi neden kullaniciya aynen soylenir; ayni nedenler toplanir.
  const others = new Map()
  for (const s of Array.isArray(skipped) ? skipped : []) {
    if (KNOWN_SKIP_REASONS.includes(s?.reason)) continue
    const why = (s?.code && reasonText(t, s.code, s.reason)) || ''
    others.set(why, (others.get(why) || 0) + 1)
  }
  return [
    c.already_linked && t('bulk.link.skip.already_linked', { count: c.already_linked }),
    c.duplicate && t('bulk.link.skip.duplicate', { count: c.duplicate }),
    c.self && t('bulk.link.skip.self', { count: c.self }),
    ...[...others].map(([why, count]) =>
      why
        ? t('bulk.link.skip.reason', { count, reason: why.replace(/\.$/, '') })
        : t('bulk.link.skip.other', { count }),
    ),
  ]
    .filter(Boolean)
    .join(' · ')
}

export default function BulkLinkModal({ open, onClose, subjectKind, sources = [], onDone }) {
  const { requirements, bulkLink } = useApp()
  const { t } = useLang()
  const { model } = useDataModel()
  const [targetId, setTargetId] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // Kismi sonuc: { linked, skipped } — atlanan varsa modal kapanmadan once gosterilir.
  const [result, setResult] = useState(null)

  useEffect(() => {
    // Completing a batch clears the parent selection while the result is still open.
    if (!open) setResult(null)
    setTargetId('')
    setError('')
  }, [open, sources])

  const config = useMemo(() => {
    if (!sources || sources.length === 0) return null

    if (subjectKind === 'requirement') {
      // Model: secilenlerin ortak birincil ust tipleri; tek aday yoksa (kok tip, karisik secim) kullanilamaz.
      const lists = sources.map((s) => getModel().primaryParentTypes(s.type))
      const common = lists[0].filter((p) => lists.every((l) => l.includes(p)))
      if (common.length !== 1) return { unavailable: true } // User (tepe) vb.
      const parentType = common[0]
      return {
        type: LINK_TYPE.SATISFIES,
        label: t('bulk.link.satisfies'),
        candidates: requirements.filter((r) => r.type === parentType),
        rule: parentRule(sources[0].type),
        otherTypeCount: requirements.filter((r) => r.type !== parentType).length,
        needsStatus: false,
      }
    }

    if (subjectKind === 'test') {
      const testType = sources[0]?.type
      const allowed = getModel().verifiesTargets(testType)
      // Bir test coklu gereksinim dogrulayabilir; zaten kurulu (birebir ayni)
      // baglar backend'de sessizce atlanir.
      return {
        type: LINK_TYPE.VERIFIES,
        label: t('bulk.link.verifies'),
        candidates: requirements.filter((r) => allowed.includes(r.type)),
        rule: linkRule('verifies', testType),
        otherTypeCount: requirements.filter((r) => !allowed.includes(r.type)).length,
        needsStatus: false,
      }
    }

    if (subjectKind === 'glossary') {
      return {
        type: LINK_TYPE.ASSIGNED_TO,
        label: t('bulk.link.assignedTo'),
        candidates: requirements,
        rule: linkRule('assigned-to'),
        otherTypeCount: 0,
        needsStatus: false,
      }
    }
    return null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sources, subjectKind, requirements, t, model])

  if (!open) return null

  const handleSubmit = async () => {
    setError('')
    if (!config || config.unavailable || !targetId) return
    setBusy(true)
    try {
      const res = await bulkLink({
        type: config.type,
        targetId,
        sourceIds: sources.map((s) => s.id),
      })
      onDone && onDone()
      const skipped = Array.isArray(res?.skipped) ? res.skipped : []
      if (skipped.length > 0) {
        // Bazi kaynaklar atlandi: kullanici nedenini gormeden modal kapanmasin.
        setResult({ linked: res?.linked ?? 0, skipped })
      } else {
        if (Number.isInteger(res?.linked))
          emitNotice('bulk.link.partial', 'success', { count: res.linked })
        onClose()
      }
    } catch (err) {
      // 409 NO_LINKS_CREATED: hicbir bag kurulamadi; atlanma nedenleri govdede.
      if (err?.cancelled) {
        // Gerekçe penceresinden vazgeçildi: seçim durur.
      } else if (err?.code === 'NO_LINKS_CREATED') {
        const why = skippedText(err.data?.skipped, t)
        setError(t('bulk.link.noneCreated') + (why ? ` (${why})` : ''))
      } else {
        setError(err.message || t('form.saveError'))
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      persistent
      open={open}
      onClose={onClose}
      title={t('bulk.link.title')}
      subtitle={result ? undefined : t('bulk.link.subtitle', { count: sources.length })}
      maxWidth="max-w-lg"
      footer={
        <div className="ui-dialog-actions">
          {!result && (
            <button
              type="button"
              onClick={handleSubmit}
              disabled={busy || !targetId || config?.unavailable}
              className="btn-primary disabled:opacity-50"
            >
              <IconLink size={16} /> {t('bulk.link.confirm')}
            </button>
          )}
          <button type="button" onClick={onClose} className="btn-secondary">
            {t(result || config?.unavailable ? 'link.close' : 'form.cancel')}
          </button>
        </div>
      }
    >
      {result ? (
        <div
          role="status"
          data-testid="bulk-link-result"
          className="space-y-1 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300"
        >
          <p className="font-semibold">{t('bulk.link.partial', { count: result.linked })}</p>
          <p data-testid="bulk-link-skipped">
            {t('bulk.link.skippedPrefix')} · {result.skipped.length} ·{' '}
            {skippedText(result.skipped, t)}
          </p>
        </div>
      ) : config?.unavailable ? (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-700 dark:bg-amber-950/30 dark:text-amber-300">
          {t('bulk.link.topLevel')}
        </p>
      ) : !config ? null : (
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-brand-700 dark:text-brand-300">
            <IconLink size={17} /> {config.label}
          </div>

          {error && (
            <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </div>
          )}

          <div>
            <label className="label" htmlFor="bulk-link-target">
              {t('link.targetLabel')}
            </label>
            <select
              id="bulk-link-target"
              className="input !py-1.5 text-sm"
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
            >
              <option value="">{t('link.select')}</option>
              {config.candidates.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.text_id} — {getDisplayLabel(r).text}
                </option>
              ))}
            </select>
            <TargetRuleHint
              rule={config.rule}
              otherTypeCount={config.otherTypeCount}
              className="mt-1"
            />
            {config.candidates.length === 0 && (
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {t('link.noCandidates')}
              </p>
            )}
          </div>
        </div>
      )}
    </Modal>
  )
}
