// ============================================================================
//  BaselineSignDialog.jsx — Baseline imzası: anlam (birden çok bekleyen satır varsa seçilir), karar
//  (onaylıyorum / koşullu / reddediyorum / inceledim), açıklama (koşullu ve ret için zorunlu) ve
//  parola yeniden doğrulaması. Parola istemi SignatureModal'ı (oy imzasıyla aynı UX) yeniden kullanır;
//  parola yalnız onun yerel state'indedir. Hata kodları (FOUR_EYES, ALREADY_SIGNED, ...) açıkça gösterilir.
// ============================================================================
import { useEffect, useState } from 'react'
import SignatureModal from '../common/SignatureModal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { baselineName } from '../../utils/baselineLabels.js'
import { useAuth } from '../../context/AuthContext.jsx'
import {
  DECISIONS_NEEDING_COMMENT,
  SIGNATURE_DECISIONS,
  signBaseline,
} from '../../services/docBaselineService.js'
import { baselineErrorText } from './baselineUtils.js'

export default function BaselineSignDialog({
  open,
  projectId,
  docId,
  baseline,
  meanings,
  onClose,
  onSigned,
}) {
  const { t } = useLang()
  const { currentUser } = useAuth()
  const [meaning, setMeaning] = useState('')
  const [decision, setDecision] = useState('approved')
  const [comment, setComment] = useState('')
  useEffect(() => {
    if (!open) return
    setMeaning(meanings?.[0]?.meaning || '')
    setDecision('approved')
    setComment('')
  }, [open, baseline?.id, meanings])

  const needsComment = DECISIONS_NEEDING_COMMENT.includes(decision)
  const commentMissing = needsComment && !comment.trim()
  const current = (meanings || []).find((m) => m.meaning === meaning)

  const extra = (
    <div className="space-y-3" data-testid="baseline-sign-extra">
      {(meanings || []).length > 1 ? (
        <label className="block text-sm font-medium text-ui-text">
          {t('bl.sign.meaning')}
          <select
            value={meaning}
            onChange={(e) => setMeaning(e.target.value)}
            data-testid="sign-meaning"
            className="ui-focus mt-1 h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2 text-[13px]"
          >
            {meanings.map((m) => (
              <option key={m.meaning} value={m.meaning}>
                {m.meaningLabel}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <fieldset>
        <legend className="mb-1 text-sm font-medium text-ui-text">{t('bl.sign.decision')}</legend>
        <div className="grid grid-cols-4 gap-1.5">
          {SIGNATURE_DECISIONS.map((d) => (
            <label
              key={d}
              className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1.5 text-xs ${
                decision === d ? 'border-ui-accent bg-ui-accent-soft' : 'border-ui-line'
              }`}
            >
              <input
                type="radio"
                name="bl-sign-decision"
                value={d}
                checked={decision === d}
                onChange={() => setDecision(d)}
                data-testid={`sign-decision-${d}`}
              />
              {t(`bl.sig.decision.${d}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="block text-sm font-medium text-ui-text">
        {t('bl.sign.comment')}
        {needsComment && <span className="text-ui-err"> *</span>}
        <textarea
          rows={2}
          maxLength={1000}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          data-testid="sign-comment"
          aria-invalid={commentMissing || undefined}
          aria-describedby={commentMissing ? 'sign-comment-req' : undefined}
          className="ui-focus mt-1 w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px]"
        />
      </label>
      {commentMissing && (
        <p id="sign-comment-req" className="-mt-2 text-xs font-medium text-ui-err">
          {t('bl.err.COMMENT_REQUIRED')}
        </p>
      )}
    </div>
  )

  return (
    <SignatureModal
      open={open}
      signer={currentUser?.name || currentUser?.username || ''}
      record={`${baselineName(baseline?.name || '', t)}${baseline?.versionLabel ? ` · ${baseline.versionLabel}` : ''}`}
      meaning={meaning}
      meaningLabel={current?.meaningLabel || meaning}
      title={t('bl.sign.title')}
      maxWidth="max-w-xl"
      extra={extra}
      submitDisabled={!meaning || commentMissing}
      formatError={(e) => baselineErrorText(e, t)}
      onCancel={onClose}
      onSubmit={async (password) => {
        const res = await signBaseline(projectId, docId, baseline.id, {
          meaning,
          decision,
          ...(comment.trim() ? { comment: comment.trim() } : {}),
          password,
        })
        onSigned?.(res)
      }}
    />
  )
}
