// ============================================================================
//  WatchToggle.jsx — İzle / izlemeyi bırak (göz düğmesi). Durum GET /watches ile
//  okunur, POST/DELETE ile değiştirilir. Öğe/belge değişince ve yeni tartışma olunca
//  uygulama içi bildirim (isteğe bağlı e-posta) gelir; tercihler bildirim sayfasındadır.
// ============================================================================
import { TOOL_ICONS } from '../common/actionIcons.js'
import { useEffect, useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button, IconButton } from '../ui/index.js'
import { listWatches, unwatch, watch } from '../../services/discussionService.js'
import { emitApiError, emitNotice } from '../../utils/notify.js'

/** `variant="row"`: madde panelinin İşlemler listesinde tam genişlikte, yazılı düğme. */
export default function WatchToggle({ entityType, entityId, size = 'sm', variant = 'icon' }) {
  const { t } = useLang()
  const { projectId } = useApp()
  const [on, setOn] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let alive = true
    setOn(false)
    if (!projectId || !entityId) return undefined
    listWatches(projectId, { entityType, entityId })
      .then((r) => alive && setOn((r?.data || []).some((w) => w.entityId === entityId)))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [projectId, entityType, entityId])
  const toggle = async () => {
    setBusy(true)
    try {
      if (on) await unwatch(projectId, entityType, entityId)
      else await watch(projectId, entityType, entityId)
      setOn(!on)
      emitNotice(on ? 'review.watch.off.done' : 'review.watch.on.done', 'success')
    } catch (e) {
      emitApiError(e)
    } finally {
      setBusy(false)
    }
  }
  if (variant === 'row')
    return (
      <Button
        className="min-h-[36px] w-full"
        onClick={toggle}
        disabled={busy}
        aria-pressed={on}
        data-testid="watch-toggle"
      >
        <TOOL_ICONS.watch size={14} />
        {on ? t('review.watch.off') : t('review.watch.on')}
      </Button>
    )
  return (
    <IconButton
      label={on ? t('review.watch.off') : t('review.watch.on')}
      size={size}
      onClick={toggle}
      disabled={busy}
      aria-pressed={on}
      data-testid="watch-toggle"
      className={on ? '!bg-ui-accent-soft !text-ui-accent-soft-fg' : ''}
    >
      <TOOL_ICONS.watch size={14} />
    </IconButton>
  )
}
