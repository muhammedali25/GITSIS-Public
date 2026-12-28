// ============================================================================
//  TriagePreview.jsx — Ayıklama adımının açılış görünümü: içerik doküman sırasıyla, sayfa gibi okunur.
//  Yüzde, kural adı ve karar düğmesi yoktur, onlar ayrıntılı görünümdedir (TriageStep.jsx). Güncellemede
//  farklar, seçim bekleyen tablo ve görseller ile yeni dosyada olmayan içerik de burada durur.
// ============================================================================
import { memo, useMemo, useState } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import { Button } from '../../ui/index.js'
import RichConflict, { RichPreview } from './RichConflict.jsx'
import { DiffBadges, DiffBody, RemovedList } from './RevisionDiff.jsx'
import SourceCandidateImages from './SourceCandidateImages.jsx'

export const PREVIEW_STEP = 300
const FRONT_SKIPPED = (c) => c.frontKind && c.frontKind !== 'uncertain' && kindOf(c) === 'reject'

/** Bu görünümden devam edilirse adayın ne olacağı: verilen karar, yoksa öneri. */
export const kindOf = (c) =>
  c.decision || (c.frontKind === 'uncertain' ? 'information' : c.classification)

const changed = ({ diff }) =>
  !diff ||
  diff.status !== 'unchanged' ||
  Boolean(diff.moved || diff.renumbered || diff.methodChanged || diff.rich)

/** Özet satırındaki sayılar bütün adaylardan hesaplanır, çizilen parçadan değil. */
export function previewCounts(candidates) {
  const n = { h: 0, t: 0, r: 0, b: 0, i: 0 }
  for (const c of candidates) {
    const kind = kindOf(c)
    if (kind === 'reject') continue
    if (kind === 'heading') n.h += 1
    else if (kind === 'requirement') n.r += 1
    else n.t += 1
    if (kind === 'heading') continue
    n.b += c.rich?.tables || 0
    n.i += c.rich?.images || 0
  }
  return n
}

const HEADING = ['text-xl', 'text-lg', 'text-base']

const Block = memo(function Block({ cand, marks, revision, projectId, images, disabled, onRich }) {
  const { t } = useLang()
  const kind = kindOf(cand)
  const no = cand.fullClauseNo || cand.clauseNo
  if (kind === 'heading') {
    const level = Math.min(6, Math.max(1, cand.level || 1))
    const Tag = `h${Math.min(6, level + 2)}`
    return (
      <div id={`cand-${cand.id}`} className="pt-2">
        <Tag className={`break-words font-bold text-ui-text ${HEADING[level - 1] || 'text-sm'}`}>
          {no && <span className="mr-2">{no}</span>}
          {(cand.explicitTitle && cand.title) || cand.text}
        </Tag>
        {revision && cand.diff && <DiffBody cand={cand} />}
      </div>
    )
  }
  const requirement = marks && kind === 'requirement'
  const conflict = revision && cand.diff?.rich
  return (
    <div
      id={`cand-${cand.id}`}
      data-kind={kind}
      className={`space-y-1 text-sm leading-relaxed text-ui-text ${
        requirement ? 'border-l-2 border-ui-accent pl-3' : ''
      } ${kind === 'reject' ? 'opacity-60' : ''}`}
    >
      {requirement && (
        <span className="block text-xs font-semibold text-ui-accent-soft-fg">
          {t('chain.ing.dec.requirement')}
        </span>
      )}
      {kind === 'reject' && (
        <span className="block text-xs font-semibold">{t('ing.pv.skipped')}</span>
      )}
      {revision && cand.diff && changed(cand) && <DiffBadges cand={cand} plain />}
      {conflict ? (
        <RichConflict
          cand={cand}
          projectId={projectId}
          images={images}
          disabled={disabled}
          onChoose={onRich}
        />
      ) : (
        <>
          {cand.rich?.state === 'ready' && cand.rich.preview?.length ? (
            <RichPreview cand={cand} t={t} />
          ) : (
            <p className="whitespace-pre-wrap break-words">
              {no && <span className="mr-2 font-semibold">{no}</span>}
              {cand.text}
            </p>
          )}
          {cand.rich && cand.rich.state !== 'ready' && (
            <p className="text-xs text-ui-warn">{t('chain.ing.rich.rowPartial')}</p>
          )}
          {cand.rich?.images > 0 && <SourceCandidateImages candidate={cand} {...images} />}
          {revision && cand.diff && <DiffBody cand={cand} />}
        </>
      )}
    </div>
  )
})

export default function TriagePreview({
  candidates,
  revision,
  removedItems = [],
  marks = true,
  projectId,
  images,
  disabled,
  onRich,
}) {
  const { t } = useLang()
  const [onlyChanges, setOnlyChanges] = useState(true)
  const [limit, setLimit] = useState(PREVIEW_STEP)
  const front = useMemo(() => candidates.filter(FRONT_SKIPPED), [candidates])
  const rows = useMemo(
    () => candidates.filter((c) => !FRONT_SKIPPED(c) && (!revision || !onlyChanges || changed(c))),
    [candidates, revision, onlyChanges],
  )
  const counts = useMemo(() => previewCounts(candidates), [candidates])
  return (
    <div data-testid="triage-preview" className="mx-auto w-full max-w-[820px] space-y-3 px-4 py-3">
      <p className="text-[13px] text-ui-text-2" data-testid="preview-counts">
        {t(marks ? 'ing.pv.counts' : 'ing.pv.countsText', counts)}
      </p>
      {revision && (
        <label className="flex items-center gap-2 text-[13px] font-semibold text-ui-text">
          <input
            type="checkbox"
            checked={onlyChanges}
            data-testid="only-changes"
            onChange={(e) => {
              setOnlyChanges(e.target.checked)
              setLimit(PREVIEW_STEP)
            }}
          />
          {t('ing.pv.onlyChanges')}
        </label>
      )}
      {front.length > 0 && (
        <details className="rounded-md border border-ui-line bg-ui-surface-2 text-[13px]">
          <summary className="ui-focus cursor-pointer rounded-md px-3 py-2 font-semibold text-ui-text-2">
            {t('ing.pv.front', { n: front.length })}
          </summary>
          <ul className="max-h-60 space-y-1 overflow-y-auto border-t border-ui-line px-3 py-2 text-ui-text-2">
            {front.map((c) => (
              <li key={c.id} className="break-words">
                {c.text}
              </li>
            ))}
          </ul>
        </details>
      )}
      {revision && <RemovedList items={removedItems} projectId={projectId} />}
      <article className="space-y-3 rounded-md border border-ui-line bg-ui-surface px-4 py-4 sm:px-8">
        {rows.length === 0 && (
          <p className="text-center text-[13px] text-ui-text-2">
            {t(revision && onlyChanges ? 'ing.pv.noChanges' : 'chain.ing.empty')}
          </p>
        )}
        {rows.slice(0, limit).map((c) => (
          <Block
            key={c.id}
            cand={c}
            marks={marks}
            revision={revision}
            projectId={projectId}
            images={images}
            disabled={disabled}
            onRich={onRich}
          />
        ))}
        {rows.length > limit && (
          <Button data-testid="preview-more" onClick={() => setLimit((n) => n + PREVIEW_STEP)}>
            {t('ing.pv.more', { n: rows.length - limit })}
          </Button>
        )}
      </article>
    </div>
  )
}
