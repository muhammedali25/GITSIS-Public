import { useCallback, useMemo, useState } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import { foldLoose } from '../../../utils/search.js'
import SourceCandidateImages from './SourceCandidateImages.jsx'

const caption = (c) => [c.fullClauseNo || c.clauseNo || c.seq, c.text.slice(0, 95)].join(' · ')
const PAGE_SIZE = 60
const field =
  'block w-full min-w-0 rounded-md border border-ui-line bg-ui-surface px-2 py-1.5 text-ui-text'
export default function PictureChoices({ projectId, draft, mode, edits, onChange, busy }) {
  const { t } = useLang()
  const [pos, setPos] = useState(0)
  const [filter, setFilter] = useState('')
  const [offset, setOffset] = useState(0)
  const version = draft.version
  const getVersion = useCallback(() => version, [version])
  const available = useMemo(
    () =>
      draft.candidates.filter((c) => {
        const decision =
          c.decision ||
          (c.classification === 'heading' || mode === 'suggested'
            ? c.classification
            : mode === 'skip'
              ? 'reject'
              : 'clause')
        return !['heading', 'reject'].includes(decision) && (!c.rich || c.rich.state === 'ready')
      }),
    [draft, mode],
  )
  const images = useMemo(
    () =>
      available.flatMap((c) =>
        Array.from({ length: c.rich?.images || 0 }, (_, index) => ({ c, index })),
      ),
    [available],
  )
  if (!images.length) return null
  const { c, index } = images[Math.min(pos, images.length - 1)]
  const edit = edits.find((e) => e.id === c.id && e.index === index)
  const change = (patch) => {
    const next = edits.filter((e) => e !== edit)
    if (patch) next.push({ id: c.id, index, ...edit, ...patch })
    onChange(next)
  }
  const query = foldLoose(filter).trim()
  const matches = available.filter(
    (d) => d.id !== c.id && (!query || foldLoose(caption(d)).includes(query)),
  )
  const targets = matches.slice(offset, offset + PAGE_SIZE)
  const end = offset + targets.length
  const active = available.find((d) => d.id === edit?.to)
  const pinned = active && !targets.includes(active)
  if (pinned) targets.unshift(active)
  return (
    <details className="rounded-lg border border-ui-line p-3 text-[13px] text-ui-text">
      <summary className="cursor-pointer font-semibold">
        {t('transfer.editPictures', { n: images.length, changes: edits.length })}
      </summary>
      <fieldset disabled={busy} className="mt-2 space-y-2">
        <label>
          {t('transfer.which')}
          <select
            className={field}
            value={pos}
            onChange={(e) => {
              setPos(Number(e.target.value))
              setFilter('')
              setOffset(0)
            }}
          >
            {images.map((x, i) => (
              <option key={i} value={i}>
                {i + 1}. {caption(x.c)} · {t('transfer.image')} {x.index + 1}
              </option>
            ))}
          </select>
        </label>
        <SourceCandidateImages
          key={c.id + '-' + index}
          projectId={projectId}
          proposalId={draft.id}
          candidate={c}
          version={version}
          getVersion={getVersion}
          saved
          initialIndex={index}
        />
        <label className="flex gap-2">
          <input
            type="checkbox"
            checked={!!edit?.exclude}
            onChange={(e) => change({ exclude: e.target.checked, to: undefined })}
          />
          {t('transfer.omit')}
        </label>
        {!edit?.exclude && (
          <>
            <label className="block">
              {t('transfer.targetSearch')}
              <input
                className={field}
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value)
                  setOffset(0)
                }}
              />
            </label>
            <p role="status" className="text-xs text-ui-text-2">
              {t('transfer.targetRange', {
                total: matches.length,
                first: matches.length ? offset + 1 : 0,
                last: end,
                left: matches.length - end,
              })}
              {pinned && ' ' + t('transfer.pinnedTarget')}
            </p>
            {matches.length > PAGE_SIZE && (
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  className="text-ui-accent underline disabled:opacity-50"
                  disabled={!offset}
                  onClick={() => setOffset(offset - PAGE_SIZE)}
                >
                  {t('transfer.prevTargets')}
                </button>
                <button
                  type="button"
                  className="text-ui-accent underline disabled:opacity-50"
                  disabled={end >= matches.length}
                  onClick={() => setOffset(end)}
                >
                  {t('transfer.nextTargets')}
                </button>
              </div>
            )}
            <label className="block">
              {t('transfer.moveTo')}
              <select
                className={field}
                value={edit?.to || ''}
                onChange={(e) => change({ to: e.target.value || undefined })}
              >
                <option value="">{t('transfer.originalPlace')}</option>
                {targets.map((d) => (
                  <option key={d.id} value={d.id}>
                    {caption(d)}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid gap-2 sm:grid-cols-[1fr_155px]">
              <label>
                {t('transfer.alt')}
                <input
                  className={field}
                  value={edit?.alt ?? ''}
                  maxLength={300}
                  onChange={(e) => change({ alt: e.target.value })}
                />
              </label>
              <label>
                {t('transfer.px')}
                <input
                  className={field}
                  value={edit?.width ?? ''}
                  type="number"
                  min={16}
                  max={4096}
                  onChange={(e) =>
                    change({ width: e.target.value === '' ? undefined : Number(e.target.value) })
                  }
                />
              </label>
            </div>
          </>
        )}
        {edit && (
          <button className="text-ui-accent underline" type="button" onClick={() => change(null)}>
            {t('transfer.resetPicture')}
          </button>
        )}
        <p className="text-xs text-ui-text-2">{t('transfer.pictureNote')}</p>
      </fieldset>
    </details>
  )
}
