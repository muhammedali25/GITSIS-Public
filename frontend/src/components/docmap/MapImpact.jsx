// ============================================================================
//  MapImpact.jsx — Etki incelemesi: seçili kartın izi açıkken sol altta duran küçük panel. İzi kartın
//  menüsü ya da "I" tuşu açar; panel açılınca odak kapatma düğmesine gelir, kapanınca karta döner.
//  Bağlantılar kodla yazılır; tam adlar ipucunda ve ekran okuyucudadır.
// ============================================================================
import { useLayoutEffect } from 'react'
import HeadingHelp from '../common/HeadingHelp.jsx'
import Mark from '../common/Mark.jsx'
import { IconClose } from '../common/Icons.jsx'
import { Button, IconButton } from '../ui/index.js'
import { SEGMENT } from '../ui/Tabs.jsx'
import { mapImpactMotionKeys } from '../../i18n/mapImpactMotionKeys.js'
import { docName, relationLabel } from '../../utils/documentRelations.js'
import { codeOf } from './mapText.js'

export default function MapImpact({
  lang,
  t,
  byId,
  origin,
  trace,
  traces,
  label,
  closeRef,
  onClose,
  onDirection,
  onReview,
  style,
}) {
  const copy = mapImpactMotionKeys[lang] || mapImpactMotionKeys.tr
  const { stop } = trace
  const up = trace.direction === 'up'
  const count = trace.docs.size - 1
  useLayoutEffect(() => closeRef.current?.focus({ preventScroll: true }), [closeRef])
  const line = (link) => (
    <>
      <span aria-hidden="true" title={label(link)}>
        {codeOf(byId.get(link.fromDocumentId))} <Mark>→</Mark> {codeOf(byId.get(link.toDocumentId))}{' '}
        · {relationLabel(t, link)}
      </span>
      <span className="sr-only">{label(link)}</span>
      {link === stop && ` · ${t('dmap.panel.suspect', { n: stop.suspect })}`}
    </>
  )
  return (
    <div
      data-dm-overlay=""
      className="dm-impact absolute z-20 flex flex-col gap-2 rounded-xl border border-ui-line bg-ui-surface py-2 pl-4 text-[13px] leading-5 text-ui-text shadow-e2"
      style={style}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="flex shrink-0 items-start gap-1 pr-2">
        <div className="min-w-0 flex-1">
          <HeadingHelp title={copy.title} help={count > 0 ? (up ? copy.hintUp : copy.hint) : ''}>
            <h3 className="truncate text-sm font-semibold leading-7" title={docName(origin)}>
              {copy.title} · {codeOf(origin)}
            </h3>
          </HeadingHelp>
        </div>
        <IconButton
          size="sm"
          ref={closeRef}
          label={copy.close}
          aria-keyshortcuts="Escape"
          onClick={onClose}
        >
          <IconClose size={14} />
        </IconButton>
      </div>
      <div
        role="group"
        aria-label={t('ie.direction')}
        className={`${SEGMENT.wrap} mr-4 shrink-0 self-start`}
      >
        {['down', 'up'].map((dir) => (
          <button
            key={dir}
            type="button"
            aria-pressed={trace.direction === dir}
            className={SEGMENT.item(trace.direction === dir)}
            onClick={() => onDirection(dir)}
          >
            <span aria-hidden="true">
              <Mark>{dir === 'up' ? '↑' : '↓'}</Mark>
            </span>
            {t(`ie.dir.${dir}`)} ({traces[dir].docs.size - 1})
          </button>
        ))}
      </div>
      <div role="status" aria-atomic="true" className="pr-4 text-ui-text-2">
        <p>{count ? copy.count(count) : up ? copy.emptyUp : copy.empty}</p>
        {stop && (
          <p>
            <span className="block text-ui-warn">{copy.stop}</span> {line(stop)}
          </p>
        )}
        {trace.references.length > 0 && <p>{copy.references}</p>}
      </div>
      {stop && (
        <Button variant="soft" className="shrink-0 self-start" onClick={() => onReview(stop)}>
          {copy.review}
        </Button>
      )}
      {(count > 0 || trace.references.length > 0) && (
        <details className="pr-4 text-ui-text-2">
          <summary className="ui-focus cursor-pointer rounded">{copy.details}</summary>
          <ul className="space-y-1 pt-1">
            {[...trace.steps.values()].map(({ link, depth }) => (
              <li key={link.id}>
                {copy.depth(depth)} · {line(link)}
              </li>
            ))}
            {trace.references.map((link) => (
              <li key={link.id}>{line(link)}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
