// ============================================================================
//  OpenFindingsNotice.jsx — Onaydan önce açık yazım bulgusu uyarısı (tek ortak bileşen).
//  İki kip: madde (entityType + entityId + version) ve belge (documentId). Yalnız UYARIR:
//  onaya göndermeyi ya da onayı hiçbir durumda engellemez; muafiyet buradan verilmez
//  (tek yeri Kalite bölümüdür). Sağlayıcı (proje) yoksa istek atmaz ve hiçbir şey çizmez.
// ============================================================================
import { useEffect, useState } from 'react'
import { useRichProject } from '../../context/RichTextContext.js'
import { onWaiversChanged } from '../../services/qualityEvents.js'
import { ENTITY_TYPES, getItemQuality, getOpenFindings } from '../../services/qualityService.js'
import { IconAlert } from '../common/Icons.jsx'
import { useT } from '../rich/useT.js'
import { getUiLang } from '../../utils/uiLang.js'
import { clip, ruleKey, sortFindings } from './qualityUtils.js'

const ITEM_ROWS = 5

export default function OpenFindingsNotice({
  entityType = null,
  entityId = null,
  version = null,
  documentId = null,
  onOpen = null,
}) {
  const t = useT()
  const projectId = useRichProject()
  const enabled = Boolean(
    projectId && (documentId || (entityId && ENTITY_TYPES.includes(entityType))),
  )
  // Muafiyet sürümü değiştirmez; verilince ya da geri alınınca yeniden okunur.
  const [waivers, setWaivers] = useState(0)
  useEffect(() => onWaiversChanged(() => setWaivers((n) => n + 1)), [])
  const target = documentId || `${entityType}:${entityId}:${version}`
  const key = `${projectId}:${target}:${waivers}`
  const [state, setState] = useState({ key: null, data: null, failed: false })

  useEffect(() => {
    if (!enabled) return undefined
    // Kayıt, sürüm ya da muafiyet değiştiyse eski yanıt atılır.
    let alive = true
    setState({ key: null, data: null, failed: false })
    const request = documentId
      ? getOpenFindings(projectId, documentId)
      : getItemQuality(projectId, entityType, entityId)
    Promise.resolve(request)
      .then((data) => alive && setState({ key, data, failed: false }))
      .catch(() => alive && setState({ key, data: null, failed: true }))
    return () => {
      alive = false
    }
  }, [enabled, key, projectId, documentId, entityType, entityId])

  if (!enabled) return null
  const quiet = (text, testId) => (
    <p role="status" className="text-xs text-ui-text-3" data-testid={testId}>
      {text}
    </p>
  )
  if (state.key !== key) return quiet(t('qa.open.checking'), 'open-findings-loading')
  if (state.failed) return quiet(t('qa.open.failed'), 'open-findings-error')

  const ruleName = (id) => (t(ruleKey(id)) === ruleKey(id) ? id : t(ruleKey(id)))
  const findingText = (f) =>
    f.messages?.[getUiLang()] ??
    (f.excerpt ? `${ruleName(f.ruleId)} · “${clip(f.excerpt, 48)}”` : ruleName(f.ruleId))
  const box = (blocking, title, children) => (
    <div
      role="status"
      data-testid="open-findings"
      className={`rounded-md px-3 py-2 text-[13px] ${
        blocking ? 'bg-ui-err-bg text-ui-err' : 'bg-ui-warn-bg text-ui-warn'
      }`}
    >
      <p className="flex items-center gap-1.5 font-semibold">
        <IconAlert size={14} />
        {title}
      </p>
      {children}
    </div>
  )

  if (documentId) {
    const items = state.data?.items || []
    if (!state.data?.total) return null
    const hidden = state.data.itemsWithFindings - items.length
    return box(
      state.data.bySeverity?.blocking > 0,
      t('qa.open.docTitle', { items: state.data.itemsWithFindings, n: state.data.total }),
      <>
        <ul className="mt-1 max-h-40 overflow-y-auto">
          {items.map((item) => {
            const body = (
              <>
                <span className="font-mono text-xs font-bold">{item.code}</span>{' '}
                <span className="text-xs">
                  {item.findings.map(findingText).join(', ')}
                  {item.total > item.findings.length
                    ? ` ${t('qa.open.more', { n: item.total - item.findings.length })}`
                    : ''}
                </span>
              </>
            )
            return (
              <li key={item.entityId} data-testid={`open-findings-item-${item.entityId}`}>
                {onOpen ? (
                  <button
                    type="button"
                    onClick={() => onOpen(item)}
                    className="ui-focus block w-full break-words py-0.5 text-left hover:underline"
                  >
                    {body}
                  </button>
                ) : (
                  <span className="block break-words py-0.5">{body}</span>
                )}
              </li>
            )
          })}
        </ul>
        {hidden > 0 && <p className="text-xs">{t('qa.open.moreItems', { n: hidden })}</p>}
      </>,
    )
  }

  const open = sortFindings(
    (state.data?.findings || []).filter((f) => !f.waived && f.severity !== 'info'),
  )
  if (!open.length) return null
  return box(
    open[0].severity === 'blocking',
    t('qa.open.title', { n: open.length }),
    <>
      <ul className="mt-1">
        {open.slice(0, ITEM_ROWS).map((f, i) => (
          <li key={f.id || `${f.ruleId}-${f.start}-${i}`} className="break-words text-xs">
            {findingText(f)}
          </li>
        ))}
      </ul>
      {open.length > ITEM_ROWS && (
        <p className="text-xs">{t('qa.open.more', { n: open.length - ITEM_ROWS })}</p>
      )}
      {onOpen && (
        <button
          type="button"
          onClick={onOpen}
          data-testid="open-findings-link"
          className="ui-focus mt-1 text-xs font-semibold underline"
        >
          {t('qa.open.link')}
        </button>
      )}
    </>,
  )
}
