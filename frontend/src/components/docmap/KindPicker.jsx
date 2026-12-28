// ============================================================================
//  Her seçenek tam doküman adlarıyla, kaynaktan hedefe doğru okunur.
// ============================================================================
import { useState } from 'react'
import { DASH, relationSentence } from '../../utils/documentRelations.js'
import RelationName from './RelationName.jsx'
import MapPopover from './MapPopover.jsx'
import { KINDS } from './mapMath.js'

export default function KindPicker({
  t,
  mode = 'link',
  fromName,
  toName,
  blocked = {},
  // Yön çevrilemiyorsa nedeni.
  reverseReason = '',
  anchor,
  containerRef,
  onPick,
  onReverse,
  onClose,
}) {
  const [other, setOther] = useState(false)
  const [name, setName] = useState('')
  const title = t(mode === 'create' ? 'dmap.pick.newTitle' : 'dmap.pick.title')
  return (
    <MapPopover
      anchor={anchor}
      containerRef={containerRef}
      width={440}
      estHeight={560}
      label={title}
      onClose={onClose}
      testId="dm-kind-picker"
    >
      <div className="sticky -top-3 z-10 mb-2 flex items-center justify-between gap-2 bg-ui-surface py-1">
        <p className="text-sm font-semibold">{title}</p>
        <button
          type="button"
          data-testid="dm-pick-reverse"
          disabled={Boolean(reverseReason)}
          className="ui-focus shrink-0 rounded-md bg-ui-accent-soft px-2 py-1.5 text-sm font-semibold text-ui-accent-soft-fg disabled:cursor-not-allowed disabled:opacity-50"
          onClick={onReverse}
        >
          ⇄ {t('dmap.link.reverse')}
        </button>
      </div>
      {reverseReason && (
        <p className="mb-2 text-xs text-ui-text-2" data-testid="dm-pick-reverse-reason">
          {reverseReason}
        </p>
      )}
      <p
        aria-live="polite"
        className="mb-2 rounded-lg bg-ui-surface-2 p-2 text-sm [overflow-wrap:anywhere]"
      >
        <span className="mb-1 block text-xs font-semibold text-ui-text-2">
          {t('dmap.link.preview')}
        </span>
        <bdi>{fromName}</bdi> → <bdi>{toName}</bdi>
      </p>
      <ul className="space-y-1">
        {KINDS.map((kind) => {
          const reason = blocked[kind]
          return (
            <li key={kind}>
              <button
                type="button"
                disabled={Boolean(reason)}
                onClick={() => (kind === 'other' ? setOther(!other) : onPick(kind))}
                aria-expanded={kind === 'other' ? other && !reason : undefined}
                data-testid={`dm-kind-${kind}`}
                className="ui-focus block w-full rounded-lg border border-transparent px-2.5 py-2 text-left hover:border-ui-line hover:bg-ui-surface-2 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-transparent disabled:hover:bg-transparent"
              >
                <span
                  className={`flex items-center gap-2 text-sm font-semibold dm-edge-kind-${kind}`}
                >
                  <svg width="28" height="8" aria-hidden="true" focusable="false">
                    <path
                      d="M1 4 H25"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeDasharray={DASH[kind]}
                    />
                    <path d="M20 0 L28 4 L20 8 Z" fill="currentColor" />
                  </svg>
                  <span className="text-ui-text">{t(`dmap.kind.${kind}`)}</span>
                </span>
                {reason !== 'verifyDirection' && (
                  <span className="mt-0.5 block text-xs text-ui-text-2 [overflow-wrap:anywhere]">
                    {relationSentence(t, { kind, customName: name }, fromName, toName)}
                  </span>
                )}
                {reason && (
                  <span className="mt-0.5 block text-xs font-medium text-ui-err">
                    {t(`dmap.reason.${reason}`)}
                  </span>
                )}
              </button>
              {kind === 'other' && other && !reason && (
                <RelationName
                  t={t}
                  creating
                  value={name}
                  onChange={setName}
                  onSave={(value) => onPick(kind, value)}
                />
              )}
            </li>
          )
        })}
      </ul>
    </MapPopover>
  )
}
