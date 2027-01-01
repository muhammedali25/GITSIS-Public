// ============================================================================
//  DeleteChildrenModal.jsx — Alt gereksinimi olan kayit silinirken (409
//  HAS_CHILDREN) sorulan karar penceresi: iptal / alt gereksinimleri baska bir
//  ustun altina tasi / tum alt agaci sil (Cop Kutusu'na; geri alinabilir).
//  Secim `onResolve({ childPolicy, newParentId })` ile useUndoableDelete'e
//  gider; sunucu kodlari (REPARENT_INVALID, LOCKED_DESCENDANT,
//  HIDDEN_DESCENDANTS) burada acik mesaj olarak gosterilir.
// ============================================================================
import { useEffect, useMemo, useState } from 'react'
import Modal from '../common/Modal.jsx'
import { TypeBadge } from '../common/Badge.jsx'
import ParentPicker from './ParentPicker.jsx'
import { parentRule } from '../../utils/targetRules.js'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { getDisplayLabel } from '../../utils/format.js'
import {
  commonParentType,
  descendantIds,
  hierarchyErrorKey,
  parentCandidates,
} from '../../utils/hierarchyOps.js'

export default function DeleteChildrenModal({ prompt, onResolve, onCancel }) {
  const { requirements } = useApp()
  const { t } = useLang()
  const open = Boolean(prompt)
  const [choice, setChoice] = useState(null) // 'reparent' | 'cascade' | null
  const [parentId, setParentId] = useState(null)
  const [busy, setBusy] = useState(false)

  const children = useMemo(() => prompt?.children || [], [prompt])
  const parentType = commonParentType(children.map((c) => c.type))

  const candidates = useMemo(() => {
    if (!prompt || !parentType) return []
    // Silinecekler, alt gereksinimler ve onlarin soyu yeni ust olamaz.
    const exclude = new Set(prompt.ids)
    for (const c of children) {
      exclude.add(c.id)
      for (const d of descendantIds(requirements, c.id)) exclude.add(d)
    }
    return parentCandidates(requirements, parentType, exclude)
  }, [prompt, children, requirements, parentType])

  // Varsayilan: silinen dugumun KENDI ustu (hepsinin ortak ustu) gecerliyse o.
  const defaultParent = useMemo(() => {
    if (!prompt) return null
    const parents = new Set(
      prompt.ids.map((id) => requirements.find((r) => r.id === id)?.parentId || null),
    )
    if (parents.size !== 1) return null
    const only = [...parents][0]
    return only && candidates.some((r) => r.id === only) ? only : null
  }, [prompt, requirements, candidates])

  useEffect(() => {
    if (!open) return
    setBusy(false)
    setParentId(defaultParent)
    setChoice(parentType && candidates.length > 0 ? 'reparent' : null)
    // Yalniz dialog (yeni istem) acildiginda sifirla.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, prompt?.ids?.join(',')])

  // Sunucu yaniti (hata) gelince tekrar etkinlestir.
  useEffect(() => {
    if (prompt?.error) setBusy(false)
  }, [prompt?.error])

  const canReparent = Boolean(parentType) && candidates.length > 0
  const canConfirm = choice === 'cascade' || (choice === 'reparent' && Boolean(parentId))

  const confirm = async () => {
    if (!canConfirm) return
    setBusy(true)
    try {
      await onResolve(
        choice === 'cascade'
          ? { childPolicy: 'cascade' }
          : { childPolicy: 'reparent', newParentId: parentId },
      )
    } finally {
      setBusy(false)
    }
  }

  const err = prompt?.error
  const errText = err
    ? hierarchyErrorKey(err.code)
      ? t(hierarchyErrorKey(err.code))
      : err.message
    : ''

  return (
    <Modal
      persistent
      open={open}
      onClose={onCancel}
      title={t('delchildren.title')}
      maxWidth="max-w-xl"
      footer={
        <>
          <button
            type="button"
            onClick={confirm}
            disabled={busy || !canConfirm}
            data-testid="dc-confirm"
            className={
              choice === 'cascade'
                ? 'btn-primary !bg-rose-600 hover:!bg-rose-700 disabled:opacity-60'
                : 'btn-primary disabled:opacity-60'
            }
          >
            {choice === 'cascade' ? t('delchildren.confirmCascade') : t('delchildren.confirmMove')}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="btn-secondary"
            data-testid="dc-cancel"
          >
            {t('form.cancel')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {errText && (
          <div
            role="alert"
            data-testid="dc-error"
            className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 dark:bg-rose-950/30 dark:text-rose-300"
          >
            {errText}
          </div>
        )}
        <p className="text-sm text-slate-700 dark:text-slate-200">
          {t('delchildren.body', { count: children.length })}
        </p>
        <ul
          className="max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 text-sm dark:divide-slate-800 dark:border-slate-700"
          data-testid="dc-children"
        >
          {children.map((c) => (
            <li key={c.id} className="flex items-center gap-2 px-3 py-1.5">
              <span className="font-mono text-xs font-bold text-brand-600 dark:text-brand-400">
                {c.text_id}
              </span>
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                {getDisplayLabel({ title: c.title, description: c.description }).text}
              </span>
              {c.type && <TypeBadge value={c.type} />}
            </li>
          ))}
        </ul>

        <fieldset className="space-y-3">
          <label className="flex items-start gap-2 text-sm">
            <input
              type="radio"
              name="dc-choice"
              className="mt-1"
              checked={choice === 'reparent'}
              disabled={!canReparent}
              onChange={() => setChoice('reparent')}
              data-testid="dc-opt-reparent"
            />
            <span className="min-w-0 flex-1">
              <span className="font-semibold">{t('delchildren.optMove')}</span>
              {!canReparent && (
                <span className="block text-xs text-amber-600 dark:text-amber-400">
                  {parentType ? t('parent.noCandidates') : t('delchildren.noCommonType')}
                </span>
              )}
              {canReparent && choice === 'reparent' && (
                <span className="mt-1.5 block">
                  <ParentPicker
                    value={parentId}
                    onChange={setParentId}
                    candidates={candidates}
                    allowNone={false}
                    rule={children[0] ? parentRule(children[0].type) : null}
                    otherTypeCount={requirements.filter((r) => r.type !== parentType).length}
                  />
                </span>
              )}
            </span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="radio"
              name="dc-choice"
              className="mt-1"
              checked={choice === 'cascade'}
              onChange={() => setChoice('cascade')}
              data-testid="dc-opt-cascade"
            />
            <span>
              <span className="font-semibold">{t('delchildren.optCascade')}</span>
              <span className="block text-xs text-slate-500 dark:text-slate-400">
                {t('delchildren.optCascadeHint')}
              </span>
            </span>
          </label>
        </fieldset>
      </div>
    </Modal>
  )
}
