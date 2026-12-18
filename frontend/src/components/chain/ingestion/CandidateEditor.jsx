// ============================================================================
//  CandidateEditor.jsx — Adayın metin / başlık / madde numarası düzenleyicisi ve
//  "imleç konumundan böl" denetimi. Ctrl+Enter kaydeder, Esc vazgeçer.
// ============================================================================
import { useEffect, useRef, useState } from 'react'
import { Button } from '../../ui/index.js'
import { useLang } from '../../../context/LanguageContext.jsx'

export default function CandidateEditor({ cand, mode = 'edit', onSave, onSplit, onCancel }) {
  const { t } = useLang()
  const [text, setText] = useState(cand.text)
  const [title, setTitle] = useState(cand.title || '')
  const [clauseNo, setClauseNo] = useState(cand.clauseNo || '')
  const heading = (cand.decision || cand.classification) === 'heading'
  const [level, setLevel] = useState(cand.level || 1)
  const [caret, setCaret] = useState(0)
  const taRef = useRef(null)

  useEffect(() => {
    const ta = taRef.current
    if (!ta) return
    ta.focus()
    if (mode === 'split') {
      // Bölme modunda imleç makul bir yere (ilk cümle sonu, yoksa ortası) konur; kullanıcı kaydırır.
      const m = /[.;:!?]\s+(?=\S)/.exec(cand.text)
      const pos = m ? m.index + m[0].length : Math.floor(cand.text.length / 2)
      ta.setSelectionRange(pos, pos)
      setCaret(pos)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const trackCaret = () => setCaret(taRef.current?.selectionStart ?? 0)
  const ops = {}
  if (text !== cand.text && text.trim() !== cand.text) ops.text = text
  if (title !== (cand.title || '') && title.trim() !== (cand.title || '')) ops.title = title
  if (clauseNo !== (cand.clauseNo || '') && clauseNo.trim() !== (cand.clauseNo || ''))
    ops.clauseNo = clauseNo || null
  if (heading && level !== (cand.level || 1)) ops.level = level
  // Boşluk değişikliği kayıtta kırpılsa bile imlecin kaynak konumu değişmiş olabilir.
  const dirty = text !== cand.text || Object.keys(ops).length > 0
  const headingLabel =
    (ops.title !== undefined ? ops.title.trim() : cand.explicitTitle && title.trim()) || text.trim()
  const invalidHeading = heading && (!headingLabel || headingLabel.length > 500)
  const invalid =
    invalidHeading || (ops.text !== undefined && (!text.trim() || text.length > 20000))
  const canSplit =
    !dirty &&
    caret > 0 &&
    caret < text.length &&
    !/[\uD800-\uDBFF]/.test(text[caret - 1]) &&
    text.slice(0, caret).trim() &&
    text.slice(caret).trim()

  const save = () => {
    if (!invalid) onSave(ops)
  }
  const onKey = (e) => {
    if (e.nativeEvent.isComposing || e.repeat) return
    if (e.key === 'Escape') {
      e.stopPropagation()
      onCancel()
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      if (mode === 'split') {
        if (canSplit) onSplit(caret)
      } else save()
    }
  }

  return (
    <div
      data-testid="candidate-editor"
      className="space-y-2 rounded-md border border-ui-accent/50 bg-ui-surface p-2"
      onKeyDown={onKey}
    >
      {cand.rich?.state === 'ready' && (
        <p className="text-xs text-ui-text-2">{t('chain.ing.rich.edit')}</p>
      )}
      {heading && (
        <p className="break-words text-xs text-ui-text-2">
          {t('transfer.headingOutput')} <strong>{headingLabel}</strong>
        </p>
      )}
      {invalidHeading && (
        <p role="alert" className="text-xs text-ui-err">
          {t('chain.err.INGESTION_HEADING_LENGTH')}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <label className="min-w-[120px] flex-1 text-xs font-semibold text-ui-text-2">
          {t('chain.ing.edit.title')}
          <input
            value={title}
            maxLength={500}
            onChange={(e) => setTitle(e.target.value)}
            className="ui-focus mt-0.5 h-7 w-full rounded border border-ui-field bg-ui-surface px-2 text-[13px] font-normal text-ui-text"
          />
        </label>
        {heading && (
          <label className="text-xs font-semibold text-ui-text-2">
            {t('importUx.level')}
            <select
              value={level}
              onChange={(e) => setLevel(Number(e.target.value))}
              data-testid="editor-level"
              className="ui-focus mt-0.5 block h-7 rounded border border-ui-field bg-ui-surface px-2 text-ui-text"
            >
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="w-28 text-xs font-semibold text-ui-text-2">
          {t('chain.ing.edit.clauseNo')}
          <input
            value={clauseNo}
            maxLength={60}
            onChange={(e) => setClauseNo(e.target.value)}
            className="ui-focus mt-0.5 h-7 w-full rounded border border-ui-field bg-ui-surface px-2 font-mono text-[13px] font-normal text-ui-text"
          />
        </label>
      </div>
      <label className="block text-xs font-semibold text-ui-text-2">
        {mode === 'split' ? t('chain.ing.edit.splitHint') : t('chain.ing.edit.text')}
        <textarea
          ref={taRef}
          value={text}
          rows={4}
          onChange={(e) => {
            setText(e.target.value)
            trackCaret()
          }}
          onKeyUp={trackCaret}
          onClick={trackCaret}
          onSelect={trackCaret}
          className="ui-focus mt-0.5 w-full rounded border border-ui-field bg-ui-surface px-2 py-1 text-[13px] font-normal leading-snug text-ui-text"
        />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        {invalid && (
          <p role="alert" className="text-xs text-ui-err">
            {t('importUx.invalid')}
          </p>
        )}
        {dirty && mode === 'split' && (
          <p className="text-xs text-ui-warn">{t('importUx.splitDirty')}</p>
        )}
        <Button
          size="sm"
          variant="primary"
          disabled={invalid}
          onClick={save}
          data-testid="editor-save"
        >
          {t('chain.ing.edit.save')}
        </Button>
        <Button
          size="sm"
          disabled={!canSplit}
          onClick={() => onSplit(caret)}
          data-testid="editor-split"
          title={dirty ? t('importUx.splitDirty') : undefined}
        >
          {t('chain.ing.edit.split', { pos: caret })}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {t('chain.ing.edit.cancel')}
        </Button>
        <span className="ml-auto text-[11px] text-ui-text-3">{t('chain.ing.edit.keys')}</span>
      </div>
    </div>
  )
}
