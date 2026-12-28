// ============================================================================
//  LinkPopover.jsx — Bir belge bağının ayrıntısı: tür (değiştirilebilir), kapsam satırı,
//  "Bağ kur'da aç" / "Matrisi aç" (hedef yoksa gizli), not ve silme. Alt alta, tek sütun.
//  `pending`: bağ henüz sunucuda kurulmadı (geçici kimlik) — değiştirme / not / silme kapalı, kısa
//  bir "kaydediliyor" satırı görünür. `link.missingRules` doluysa sakin tek satırlık kural uyarısı.
// ============================================================================
import { useId, useRef, useState } from 'react'
import { documentMenus } from '../../i18n/documentMenus.js'
import { docName, relationLabel, relationSentence } from '../../utils/documentRelations.js'
import RelationName from './RelationName.jsx'
import MapPopover from './MapPopover.jsx'
import { KINDS } from './mapMath.js'
import { remainingCharacters } from './mapText.js'
import { IconClose } from '../common/Icons.jsx'

const LINK_NOTE_MAX = 1000

export default function LinkPopover({
  t,
  lang,
  link,
  fromDoc,
  toDoc,
  blocked = {},
  canEdit = false,
  // Kişi bağ düzenleyebilir ama kaynak doküman başkasının.
  denied = '',
  pending = false,
  anchor,
  containerRef,
  workbench = null,
  matrix = null,
  onChangeKind,
  onReverse,
  reverseBlocked,
  onSaveNote,
  onDelete,
  onGo,
  onClose,
}) {
  const [note, setNote] = useState(link.note || '')
  const noteId = useId()
  const labels = documentMenus(lang)
  // Parent tracks the pending save even if the panel is closed and reopened.
  const writing = useRef(false)
  const editable = canEdit && !pending
  const noteChanged = editable && note !== (link.note || '')
  const saveNote = async () => {
    if (!noteChanged || writing.current) return
    writing.current = true
    try {
      await onSaveNote(note)
    } finally {
      writing.current = false
    }
  }
  const close = () => {
    void saveNote()
    onClose()
  }
  const fromName = docName(fromDoc)
  const toName = docName(toDoc)
  // Kaydedilmiş ad her zaman bağdan gelir. Geri al / yinele ve sunucu reddi,
  // artık geçerli olmayan bir adın kayıtlı gibi görünmesine yol açmamalı.
  const [nameDraft, setNameDraft] = useState(null)
  const editingName = editable && nameDraft !== null
  const customName = editingName ? nameDraft : link.customName || ''
  const kind = editingName ? 'other' : link.kind
  const preview = { kind, customName }
  const cov = link.coverage
  const pct = cov && Number.isFinite(cov.percent) ? cov.percent : null
  const suspect = Number(link.suspect) || 0
  const missingRules = Array.isArray(link.missingRules) && link.missingRules.length > 0
  const action =
    'ui-focus -mx-2 block w-[calc(100%+1rem)] rounded-md px-2 py-1.5 text-left text-sm font-semibold text-ui-accent-soft-fg hover:bg-ui-surface-2'
  return (
    <MapPopover
      anchor={anchor}
      containerRef={containerRef}
      width={400}
      estHeight={canEdit ? 320 : 200}
      label={labels.inspect}
      onClose={close}
      testId="dm-link-popover"
    >
      <div className="mb-2 flex items-start gap-2">
        <p className="min-w-0 flex-1 text-sm font-semibold [overflow-wrap:anywhere]">
          <span className="block" data-testid="dm-pop-direction">
            <bdi>{fromName}</bdi> → <bdi>{toName}</bdi>
          </span>
          {editingName && (
            <span className="block text-xs font-normal text-ui-text-2">
              {t('dmap.link.saved', { name: relationLabel(t, link) })}
            </span>
          )}
        </p>
        <button
          type="button"
          onClick={close}
          aria-label={t('dmap.pop.close')}
          className="ui-focus -mr-1 -mt-1 inline-flex h-7 w-7 items-center justify-center rounded-md text-ui-text-3 hover:bg-ui-surface-3 hover:text-ui-text"
        >
          <IconClose size={14} />
        </button>
      </div>

      <p className="text-sm tabular-nums" data-testid="dm-pop-coverage">
        {pct != null
          ? t('dmap.edge.coverage', { n: pct, covered: cov.covered ?? 0, total: cov.total ?? 0 })
          : t('dmap.edge.coverageNone')}
      </p>
      {suspect > 0 && (
        <p className="mt-0.5 text-sm font-medium text-ui-warn">
          {t('dmap.edge.suspect', { n: suspect })}
        </p>
      )}
      {missingRules && (
        <p className="mt-1 text-xs text-ui-warn" data-testid="dm-pop-rules">
          {t('dmap.pop.missingRules')}
        </p>
      )}
      {pending && (
        <p className="mt-1 text-xs text-ui-text-3" role="status" data-testid="dm-pop-pending">
          {t('dmap.pop.saving')}
        </p>
      )}
      {(workbench || matrix) && (
        <div className="mt-2 border-t border-ui-line pt-1.5">
          {workbench && (
            <button
              type="button"
              className={action}
              onClick={() => onGo(workbench)}
              data-testid="dm-pop-workbench"
            >
              {labels.workbench}
            </button>
          )}
          {matrix && (
            <button
              type="button"
              className={action}
              onClick={() => onGo(matrix)}
              data-testid="dm-pop-matrix"
            >
              {labels.matrix}
            </button>
          )}
        </div>
      )}
      {(canEdit || denied) && (
        <p className="mb-2 mt-1 text-xs text-ui-text-2">
          {canEdit ? labels.linkImpact : t(`dmap.reason.${denied}`)}
        </p>
      )}
      {canEdit ? (
        <label className="mb-1 block text-xs font-semibold text-ui-text-3">
          {labels.relation}
          <select
            value={kind}
            disabled={!editable}
            onChange={(e) => {
              const next = e.target.value
              setNameDraft(next === 'other' ? link.customName || '' : null)
              if (next !== 'other' && next !== link.kind) onChangeKind(next)
            }}
            data-testid="dm-pop-kind"
            className="ui-focus mt-1 block h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2 text-sm text-ui-text"
          >
            {KINDS.map((k) => (
              <option key={k} value={k} disabled={k !== link.kind && Boolean(blocked[k])}>
                {t(`dmap.kind.${k}`)}
                {k !== link.kind && blocked[k] ? ` — ${t(`dmap.reason.${blocked[k]}`)}` : ''}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="mb-1 text-sm font-semibold [overflow-wrap:anywhere]">
          {relationLabel(t, link)}
        </p>
      )}
      <p
        aria-live="polite"
        data-testid="dm-pop-preview"
        className="mb-2 rounded-lg bg-ui-surface-2 p-2 text-sm [overflow-wrap:anywhere]"
      >
        <span className="mb-1 block text-xs font-semibold text-ui-text-2">
          {t('dmap.link.preview')}
        </span>
        {relationSentence(t, preview, fromName, toName)}
      </p>
      {editable && kind === 'other' && (
        <RelationName
          t={t}
          nameLabel={labels.customName}
          value={customName}
          onChange={setNameDraft}
          disabled={link.kind === 'other' ? customName.trim() === link.customName : !!blocked.other}
          onSave={async (value) => {
            if (await onChangeKind('other', value))
              setNameDraft((current) => (current === nameDraft ? null : current))
          }}
        />
      )}
      {editable && (
        <div className="mb-2">
          <button
            type="button"
            data-testid="dm-pop-reverse"
            className={action + ' disabled:opacity-50'}
            disabled={!!reverseBlocked || kind !== link.kind}
            onClick={onReverse}
          >
            ⇄ {labels.reverse}
          </button>
          {kind !== link.kind && (
            <p className="text-xs text-ui-text-2">{t('dmap.link.saveFirst')}</p>
          )}
          {kind === link.kind && reverseBlocked && (
            <p
              className={`text-xs ${['owner', 'locked'].includes(reverseBlocked) ? 'text-ui-text-2' : 'text-ui-err'}`}
            >
              {t(`dmap.reason.${reverseBlocked}`)}
            </p>
          )}
        </div>
      )}

      {canEdit ? (
        <div className="mt-2 border-t border-ui-line pt-2 text-xs font-semibold text-ui-text-3">
          <label htmlFor={noteId}>{labels.linkNote}</label>
          <textarea
            id={noteId}
            aria-describedby={`${noteId}-remaining`}
            value={note}
            rows={2}
            maxLength={LINK_NOTE_MAX}
            disabled={!editable}
            lang={lang}
            placeholder={t('dmap.pop.notePlaceholder')}
            onChange={(e) => setNote(e.target.value)}
            onBlur={saveNote}
            data-testid="dm-pop-note"
            className="ui-focus mt-1 block w-full resize-none rounded-md border border-ui-field bg-ui-surface px-2 py-1 text-sm font-normal text-ui-text"
          />
          <p id={`${noteId}-remaining`} className="tabular-nums">
            {remainingCharacters(t, note, LINK_NOTE_MAX)}
          </p>
        </div>
      ) : (
        link.note && <p className="mt-2 border-t border-ui-line pt-2 text-sm">{link.note}</p>
      )}

      {canEdit && (
        <button
          type="button"
          onClick={onDelete}
          disabled={!editable}
          data-testid="dm-pop-delete"
          className="ui-focus -mx-2 mt-2 block w-[calc(100%+1rem)] rounded-md px-2 py-1.5 text-left text-sm font-semibold text-ui-err hover:bg-ui-err-bg disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
        >
          {labels.unlink}
        </button>
      )}
    </MapPopover>
  )
}
