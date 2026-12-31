import { motion, quiet, watchMotion } from '../../utils/buttonMotion.js'
// ============================================================================
//  FavoriteStar.jsx — Sık kullanılanlara ekle / çıkar yıldızı (madde 23).
//    <FavoriteStar entityType="document" entityId={doc.id} projectId={pid} />
//  entityType: 'document' | 'requirement' | 'testcase'. Belge başlığına (SpecDocument.jsx) ve
//  madde panelinin başlığına bağlanır; palet ve belge değiştirici aynı depoyu kullanır.
//  `variant="row"`: belgenin "Diğer" listesinde WatchToggle'ın satır biçimiyle aynı yazılı düğme.
// ============================================================================
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { emitNotice } from '../../utils/notify.js'
import { Button, Tooltip } from '../ui/index.js'
import ActionMark from '../ui/ActionMark.jsx'
import { useActiveProjectId, useFavorites } from './useFavorites.js'

export function StarGlyph({ filled, size = 15 }) {
  return (
    <svg
      data-oa6="star"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9 6.8 19.7l1-5.9L3.5 9.7l5.9-.8L12 3.5z" />
    </svg>
  )
}

export default function FavoriteStar({
  entityType,
  entityId,
  projectId,
  code = '',
  title = '',
  className = '',
  size = 15,
  variant = 'icon',
}) {
  const { t } = useLang()
  const activeProjectId = useActiveProjectId()
  const { has, isPending, toggle } = useFavorites()
  const pid = projectId ?? activeProjectId
  const [result, setResult] = useState(null)
  useEffect(() => {
    if (!result) return
    const timer = setTimeout(() => setResult(null), 1500)
    return () => clearTimeout(timer)
  }, [result])
  const button = useRef(null)
  useLayoutEffect(() => {
    if (result?.state !== 'success' || quiet()) return
    const mark = button.current?.querySelector('.gx-action-mark')
    if (!mark) return
    motion.pulse(mark)
    return watchMotion([mark])
  }, [result])
  if (!entityId || !pid) return null
  const on = has(entityType, entityId)
  const busy = isPending(entityType, entityId)
  const label = busy ? t('ux262.e.favoritePending') : on ? t('fav.remove') : t('fav.add')
  const target = JSON.stringify([pid, entityType, entityId])
  const state = result?.target === target && result.on === on ? result.state : 'idle'
  const onClick = async () => {
    setResult(null)
    try {
      // The store changes optimistically. Only the resolved write confirms it.
      // false means a successful removal, undefined means no write.
      const saved = await toggle({ projectId: pid, entityType, entityId, code, title })
      if (typeof saved === 'boolean') setResult({ target, on: saved, state: 'success' })
    } catch {
      setResult({ target, on, state: 'error' })
      emitNotice('fav.failed')
    }
  }
  if (variant === 'row')
    return (
      <Button
        className="min-h-[36px] w-full"
        onClick={onClick}
        loading={busy}
        actionIcon={<StarGlyph filled={on} size={14} />}
        actionState={state}
        aria-pressed={on}
        ref={button}
        data-testid="favorite-star"
      >
        {label}
      </Button>
    )
  return (
    <Tooltip label={label}>
      <button
        type="button"
        aria-pressed={on}
        aria-label={label}
        aria-busy={busy}
        disabled={busy}
        ref={button}
        data-testid="favorite-star"
        data-action-state={busy ? 'pending' : state}
        onClick={onClick}
        className={`gx-press ui-focus inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md hover:bg-ui-surface-3 ${
          on ? 'text-ui-warn' : 'text-ui-text-3 hover:text-ui-text'
        } ${className}`}
      >
        <ActionMark state={busy ? 'pending' : state}>
          <StarGlyph filled={on} size={size} />
        </ActionMark>
      </button>
    </Tooltip>
  )
}
