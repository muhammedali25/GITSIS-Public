import { useEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { getItemRow } from '../../services/queryService.js'
import RichContent from '../rich/RichContent.jsx'
import { Button, Dialog } from '../ui/index.js'

// Matris hücresindeki metin kısaltılmıştır. Tam içeriği yalnız istek üzerine, aynı
// kullanıcı ve proje için oku. Matris yenilenince yeni referansla yetkiyi tekrar denetle.
export default function ParentItemDialog({ projectId, actorId, parent, onClose }) {
  const { t } = useLang()
  const [result, setResult] = useState(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const finish = (item) => {
      if (!signal.aborted) setResult({ parent, item })
    }
    getItemRow(projectId, 'requirement', parent.id, { signal, expectedActorId: actorId }).then(
      (row) => {
        const matches = row?.id === parent.id && (!row.projectId || row.projectId === projectId)
        finish(matches ? row : null)
      },
      () => finish(null),
    )
    return () => controller.abort()
  }, [projectId, actorId, parent, attempt])

  const loading = result?.parent !== parent
  const item = loading ? null : result.item
  const title = [t('matrix.group.parent'), parent.text_id].filter(Boolean).join(' · ')
  const subtitle = [
    item?.documentPlacement?.code,
    item?.version && t('view.meta.version', { v: item.version }),
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <Dialog
      open
      fullScreen
      title={<span data-preserve-case="">{title}</span>}
      subtitle={subtitle}
      onClose={onClose}
    >
      <div
        role="region"
        aria-label={t('bl.field.text')}
        aria-busy={loading}
        tabIndex={0}
        data-modal-initial-focus=""
        className="ui-focus h-full overflow-auto overscroll-contain rounded-lg"
      >
        <div className="mx-auto max-w-5xl p-2 text-ui-text [overflow-wrap:anywhere] sm:p-6">
          {loading ? (
            <p role="status" className="text-ui-text-2">
              {t('docPage.parent.loading')}
            </p>
          ) : !item ? (
            <div className="flex flex-wrap items-center gap-3">
              <p role="alert">{t('docPage.parent.unavailable')}</p>
              <Button
                onClick={(e) => {
                  e.currentTarget.closest('[role="region"]')?.focus()
                  setResult(null)
                  setAttempt((n) => n + 1)
                }}
              >
                {t('address.retry')}
              </Button>
            </div>
          ) : (
            <>
              {item.title && (
                <h3
                  data-preserve-case=""
                  className="mb-3 whitespace-pre-line text-[17px] font-semibold leading-snug"
                >
                  {item.title}
                </h3>
              )}
              <RichContent
                plain
                glossary={false}
                html={item.description}
                className="whitespace-pre-line text-[15px] [&.rte-content]:leading-relaxed [&_p+p]:mt-3"
              />
            </>
          )}
        </div>
      </div>
    </Dialog>
  )
}
