// ============================================================================
//  MapAnnotation.jsx — Haritada çerçeve (madde 7) ya da yapışkan not (madde 8).
//  Çerçeve: blokların ARKASINDA etiketli yuvarlak dikdörtgen; yalnız etiketinden sürüklenir (gövdesi
//  tıklamayı tuvale bırakır: kaydırma bozulmaz), köşe tutamacıyla boyutlanır, etikete çift tıklayınca
//  yeniden adlandırılır. Katlama denetimi ayrı bir katmanda, kartların üzerindedir.
//  Not: küçük kart; gövdesinden sürüklenir, çift tıklayınca yerinde düzenlenir (en çok 500 karakter).
//  Düzenleyicide kısayollar, sınıra yaklaşınca kalan karakter sayısı ve görünürlük uyarısı.
//  Sürükleme / boyutlama / klavye tuval (DocumentMap) tarafından yönetilir: `data-ann-id`,
//  `data-ann-grip` (sürükleme tutamağı) ve `data-ann-handle` (köşe) işaretlerine bakılır.
// ============================================================================
import { memo, useEffect, useId, useRef, useState } from 'react'
import { ANN_TEXT_MAX } from './mapTools.js'

function Editor({ kind, initial, labels, onCommit, onCancel }) {
  const [text, setText] = useState(initial || '')
  const hintId = useId()
  const ref = useRef(null)
  const done = useRef(false)
  useEffect(() => {
    ref.current?.focus({ preventScroll: true })
    ref.current?.select?.()
  }, [])
  const commit = () => {
    if (done.current) return
    done.current = true
    onCommit(text.slice(0, ANN_TEXT_MAX))
  }
  const cancel = () => {
    done.current = true
    onCancel()
  }
  const onKeyDown = (e) => {
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      cancel()
    } else if (e.key === 'Enter' && (kind === 'frame' || e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      commit()
    }
  }
  const common = {
    ref,
    value: text,
    maxLength: ANN_TEXT_MAX,
    onChange: (e) => setText(e.target.value),
    onBlur: commit,
    onKeyDown,
    'data-testid': 'dm-ann-editor',
  }
  return (
    <div
      data-dm-overlay=""
      className="flex min-h-0 flex-1 flex-col gap-1"
      onPointerDown={(e) => e.stopPropagation()}
    >
      {kind === 'frame' ? (
        <input
          {...common}
          aria-label={labels.framePlaceholder}
          placeholder={labels.framePlaceholder}
          className="ui-focus h-7 w-56 rounded-md border border-ui-field bg-ui-surface px-2 text-xs font-semibold text-ui-text"
        />
      ) : (
        <textarea
          {...common}
          aria-label={labels.notePlaceholder}
          aria-describedby={hintId}
          placeholder={labels.notePlaceholder}
          className="ui-focus min-h-0 w-full flex-1 resize-none rounded-md border border-ui-field bg-ui-surface px-2 py-1 text-[13px] text-ui-text"
        />
      )}
      {kind === 'note' && (
        <div id={hintId} className="text-xs leading-4 text-ui-text-2">
          <p>{labels.noteKeys}</p>
          <p className="font-semibold tabular-nums">{labels.remaining(text, ANN_TEXT_MAX)}</p>
          <p data-testid="dm-note-hint">{labels.hint}</p>
        </div>
      )}
    </div>
  )
}

function MapAnnotation({
  ann,
  selected = false,
  receiving = false,
  foldable = false,
  editing = false,
  canEdit = false,
  labels,
  registerRef,
  onFocus,
  onEdit,
  onCommit,
  onCancel,
}) {
  const style = { width: ann.w, height: ann.h, '--dm-at': `translate(${ann.x}px, ${ann.y}px)` }
  const text = ann.text || ''
  const handle = canEdit && (
    <span data-ann-handle="" aria-hidden="true" title={labels.resize} className="dm-ann-handle" />
  )
  const editor = editing && (
    <Editor
      kind={ann.kind}
      initial={text}
      labels={labels}
      onCommit={(v) => onCommit(ann.id, v)}
      onCancel={onCancel}
    />
  )
  if (ann.kind === 'frame') {
    return (
      <div
        className="dm-ann dm-frame"
        data-ann-id={ann.id}
        data-kind="frame"
        data-receiving={receiving || undefined}
        data-color={ann.color || undefined}
        data-selected={selected ? 'true' : undefined}
        data-testid={`dm-frame-${ann.id}`}
        style={style}
      >
        <div
          className="pointer-events-auto absolute left-2 top-2 max-w-[calc(100%-16px)]"
          style={foldable && !editing ? { maxWidth: 'calc(100% - 112px)' } : undefined}
        >
          {editor || (
            <div
              ref={(el) => registerRef?.(ann.id, el)}
              role="button"
              tabIndex={0}
              data-ann-grip=""
              aria-label={labels.frameAria(text || labels.frameDefault)}
              title={canEdit ? labels.edit : undefined}
              onFocus={() => onFocus?.(ann.id)}
              onDoubleClick={() => canEdit && onEdit?.(ann.id)}
              className="dm-frame-label ui-focus truncate rounded-md px-2 py-0.5 text-xs font-semibold"
            >
              {text || labels.frameDefault}
            </div>
          )}
        </div>
        {canEdit &&
          !editing &&
          ['nw', 'n', 'ne', 'w', 'e', 'sw', 's', 'se'].map((dir) => (
            <span
              key={dir}
              data-ann-handle={dir}
              className="dm-frame-grip"
              title={labels.resize}
              aria-hidden="true"
              style={{
                left: dir.includes('w') ? '0' : dir.includes('e') ? '100%' : '50%',
                top: dir.includes('n') ? '0' : dir.includes('s') ? '100%' : '50%',
                cursor: dir + '-resize',
              }}
            />
          ))}
      </div>
    )
  }
  return (
    <div
      className={editing ? 'dm-ann z-10 min-h-[11rem] min-w-[14rem]' : 'dm-ann'}
      data-ann-id={ann.id}
      data-kind="note"
      data-editing={editing ? '' : undefined}
      data-color={ann.color || undefined}
      data-selected={selected ? 'true' : undefined}
      data-testid={`dm-note-${ann.id}`}
      style={style}
    >
      <div
        ref={(el) => registerRef?.(ann.id, el)}
        role={editing ? 'group' : 'button'}
        tabIndex={editing ? -1 : 0}
        data-ann-grip=""
        aria-label={labels.noteAria(text || labels.noteEmpty)}
        title={canEdit && !editing ? labels.edit : undefined}
        onFocus={() => onFocus?.(ann.id)}
        onDoubleClick={() => canEdit && onEdit?.(ann.id)}
        className="dm-note ui-focus flex h-full w-full flex-col overflow-hidden px-2.5 py-2 text-left"
      >
        {editor || (
          <p
            className={`whitespace-pre-wrap break-words text-[13px] leading-5 ${text ? '' : 'italic text-ui-text-3'}`}
          >
            {text || labels.noteEmpty}
          </p>
        )}
      </div>
      {handle}
    </div>
  )
}

export default memo(MapAnnotation)
