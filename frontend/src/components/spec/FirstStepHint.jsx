// ============================================================================
//  FirstStepHint.jsx — Yeni, BOŞ belgede (hiç düğüm yok) ve kullanıcı belgeyi düzenleyebiliyorken
//  belge türüne uygun başlık, düz metin ve içe aktarma seçeneklerini gösterir.
//  Alt+Enter, belge tipinin izin verdiği ilk madde türünü
//  belgenin sonuna ekler ve yerinde düzenleyicide açar (yazım akışındaki Alt+Enter ile aynı his).
// ============================================================================
import { insertTypesFor } from './documentModel.js'
import { useEffect, useRef } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useDocumentWindow } from '../../context/DocumentWindow.jsx'
import { Button } from '../ui/index.js'
import { IconDoc } from '../common/Icons.jsx'
import { dialogIsOpen, isTypingTarget } from '../shell/shortcuts.js'
import '../../styles/editor-plus.css'

/**
 * Belge tipine göre ilk maddenin gövdesi (createNode). Sıra: gereksinim, test maddesi, serbest metin.
 * env: { doc, can(perm, comp) } — writingModel.newItemAfter ile aynı kural.
 * @returns {object | null}
 */
export function firstItemBody({ doc, can }) {
  const type = doc?.type || {}
  const kinds = Array.isArray(type.nodeKinds) && type.nodeKinds.length ? type.nodeKinds : null
  const allowed = (k) => !kinds || kinds.includes(k)
  const at = { position: 'last' }
  if (can) {
    const [rt] = insertTypesFor(type, 'requirement', { can })
    const [tt] = insertTypesFor(type, 'test', { can })
    if (tt && (!rt || type.authoringPurpose === 'test'))
      return { kind: 'testItem', ...at, testCase: { type: tt, title: '' } }
    if (rt) return { kind: 'requirement', ...at, requirement: { type: rt } }
  }
  if (allowed('text')) return { kind: 'text', ...at, body: '' }
  return null
}

export default function FirstStepHint({
  onFirstItem,
  onRequirement,
  onTest,
  onHeading,
  onText,
  textFirst = false,
  canHeading = true,
}) {
  const { t } = useLang()
  const { paused } = useDocumentWindow()
  const busy = useRef(false)
  const run = useRef(onFirstItem)
  run.current = textFirst && onText ? onText : onFirstItem
  useEffect(() => {
    if (paused) return
    const on = (e) => {
      if (e.key !== 'Enter' || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      if (e.defaultPrevented || e.isComposing || dialogIsOpen() || isTypingTarget(e.target)) return
      e.preventDefault()
      if (busy.current) return
      busy.current = true
      Promise.resolve(run.current?.()).finally(() => {
        busy.current = false
      })
    }
    document.addEventListener('keydown', on)
    return () => document.removeEventListener('keydown', on)
  }, [paused])
  return (
    <div className="ep-first mx-auto mt-10 max-w-md text-center" data-testid="first-step-hint">
      <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-ui-surface-2 text-ui-text-3">
        <IconDoc size={24} />
      </span>
      <h2 className="text-base font-semibold text-ui-text">{t('ep.first.title')}</h2>
      <p className="mt-1 text-[13px] text-ui-text-2" data-testid="first-step-text">
        {t(textFirst ? 'ep.first.textHint' : 'ep.first.hint')}
      </p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        {onRequirement && (
          <Button
            size="sm"
            variant="primary"
            onClick={onRequirement}
            data-testid="first-step-requirement"
          >
            {t('ep.first.requirement')}
          </Button>
        )}
        {onTest && (
          <Button
            size="sm"
            variant={onRequirement ? 'secondary' : 'primary'}
            onClick={onTest}
            data-testid="first-step-test"
          >
            {t('ep.first.test')}
          </Button>
        )}
        {onText && (
          <Button
            size="sm"
            variant={textFirst ? 'primary' : 'secondary'}
            onClick={onText}
            data-testid="first-step-add-text"
          >
            {t('ep.first.text')}
          </Button>
        )}
        {canHeading && (
          <Button
            size="sm"
            variant={onRequirement || onTest || textFirst ? 'secondary' : 'primary'}
            onClick={onHeading}
            data-testid="first-step-heading"
          >
            {t('ep.first.heading')}
          </Button>
        )}
      </div>
    </div>
  )
}
