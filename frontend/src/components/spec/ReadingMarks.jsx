import { useMemo } from 'react'
import { useUiPref } from '../../utils/uiPrefs.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { IconChevron } from '../common/Icons.jsx'
import { nodeTitleOf } from './documentModel.js'

// Never persist document labels, body, or approval state. Resolve IDs against
// the current access-scoped document each time a bookmark is displayed.
function visibleIds(ids, index) {
  return new Set(Array.isArray(ids) ? ids.filter((id) => index.has(id)) : [])
}

/** Kişinin bu sürümde okudu diye işaretlediği bölümler. */
export function readSections(prefs, version, headings) {
  return visibleIds(prefs?.version === version ? prefs?.read : null, headings)
}

function toggle(ids, id) {
  return ids.has(id) ? [...ids].filter((v) => v !== id) : [id, ...ids]
}

/** Sol bölmenin satırı: yazılar tek çizgide başlar, üzerine gelince beliren zemin iki yana 6 px taşar. */
export const OUTLINE_ROW =
  'ui-focus -mx-1.5 min-h-7 w-[calc(100%+0.75rem)] rounded-md px-1.5 text-start hover:bg-ui-surface-3'
export const OUTLINE_TITLE = 'text-xs font-semibold uppercase tracking-wider text-ui-text-3'

const action =
  OUTLINE_ROW + ' block py-1 text-[13px] font-medium text-ui-text aria-pressed:bg-ui-accent-soft'

export default function ReadingMarks({ scope, outline }) {
  const { t } = useLang()
  const { byId, selected, sectionId, version, onJump } = scope
  const [prefs, save] = useUiPref('reading:' + scope.key, null)
  const [open, setOpen] = useUiPref('readingOpen', false)
  const headings = useMemo(() => new Set(outline.map((h) => h.id)), [outline])
  const read = useMemo(() => readSections(prefs, version, headings), [prefs, version, headings])
  const marks = useMemo(() => visibleIds(prefs?.marks, byId), [prefs, byId])
  const section = headings.has(sectionId) && byId.get(sectionId)
  const target = selected || section
  const marked = marks.has(target?.id)
  const done = read.has(sectionId)
  const updateMarks = (id) => save({ ...prefs, marks: toggle(marks, id) })
  const label = (node) =>
    [node.number, nodeTitleOf(node)].filter(Boolean).join(' ') || t('spec.s.paragraph')
  if (!byId.size) return null
  return (
    <details
      open={open}
      onToggle={(e) => e.currentTarget.open !== open && setOpen(e.currentTarget.open)}
      className="group/reading mb-2 text-ui-text-2"
    >
      <summary
        title={t('spec.s.personalOnlyDoesNotCountAs')}
        className={`${OUTLINE_ROW} ${OUTLINE_TITLE} flex cursor-pointer list-none items-center gap-2`}
      >
        <span className="min-w-0 flex-1">
          {t('spec.s.myReading')} {outline.length > 0 && `· ${read.size}/${outline.length}`}
          {marks.size > 0 && ` · ${marks.size} ${t('spec.s.saved')}`}
        </span>
        <IconChevron size={14} className="-mr-1 shrink-0 group-open/reading:rotate-90" />
      </summary>
      <div>
        {target ? (
          <>
            {target !== section && (
              <p className="truncate py-1 text-xs" title={label(target)}>
                {label(target)}
              </p>
            )}
            <button
              type="button"
              className={action}
              aria-pressed={marked}
              data-testid="reading-bookmark"
              onClick={() => updateMarks(target.id)}
            >
              {marked ? t('spec.s.removeBookmark') : t('spec.s.addBookmark')}
            </button>
          </>
        ) : (
          <p className="py-1 text-xs">{t('spec.s.clickASectionToBookmarkWhere')}</p>
        )}
        {section && (
          <button
            type="button"
            className={action}
            aria-pressed={done}
            data-testid="reading-mark"
            onClick={() => save({ ...prefs, version, read: toggle(read, sectionId) })}
          >
            <span className="block text-xs font-normal text-ui-text-2 [overflow-wrap:anywhere]">
              {label(section)}
            </span>
            {done ? t('spec.s.markSectionAsUnread') : t('spec.s.markSectionAsRead')}
          </button>
        )}
        {[...marks].map((id) => (
          <button
            type="button"
            className={action + ' truncate text-ui-accent-soft-fg'}
            key={id}
            title={label(byId.get(id))}
            onClick={() => onJump(id)}
          >
            ↳ {label(byId.get(id))}
          </button>
        ))}
      </div>
    </details>
  )
}
