// ============================================================================
//  RichConflict.jsx — Güncellemede değişen tablo ve görsel: dokümandaki ve yeni dosyadaki hali yan yana,
//  dar ekranda alt alta. Uygulamada düzenlenmiş içerikte hangisinin kalacağını kullanıcı seçer. Yeni
//  dosyadaki içerik tam okunamadıysa dokümandaki korunur, seçim yoktur. Sunucu seçimi yeniden denetler.
// ============================================================================
import { useEffect, useId, useState } from 'react'
import { richResolver } from '../../../utils/richResolver.js'
import { useLang } from '../../../context/LanguageContext.jsx'
import SourceCandidateImages from './SourceCandidateImages.jsx'

/** Paragraf ve gerçek tablo. Sunucu yapılandırılmış veri gönderir (HTML değil), metin kaçışlı çizilir. */
export function RichBlocks({ blocks, t, className = '' }) {
  if (!Array.isArray(blocks) || !blocks.length) return null
  return (
    <div data-testid="rich-preview" className={`space-y-1.5 ${className}`}>
      {blocks.map((b, i) =>
        b.kind === 'table' ? (
          <div key={i} className="max-w-full overflow-x-auto">
            <table
              aria-label={t('chain.ing.rich.previewTable')}
              className="border-collapse text-[12px] text-ui-text"
            >
              <tbody>
                {(b.rows || []).map((r, ri) => (
                  <tr key={ri}>
                    {(r.cells || []).map((c, ci) => {
                      const Cell = r.header ? 'th' : 'td'
                      return (
                        <Cell
                          key={ci}
                          colSpan={c.span || undefined}
                          rowSpan={c.rowSpan || undefined}
                          className={`border border-ui-line px-1.5 py-0.5 text-left align-top break-words ${
                            r.header ? 'bg-ui-surface-3 font-semibold' : ''
                          }`}
                        >
                          {c.text}
                        </Cell>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            {b.more > 0 && (
              <p className="mt-0.5 text-[11px] text-ui-text-3">
                {t('chain.ing.rich.moreRows', { n: b.more })}
              </p>
            )}
          </div>
        ) : (
          <p key={i} className="break-words">
            {b.text}
          </p>
        ),
      )}
    </div>
  )
}

/** Hazır zengin adayın kaynaktaki görünümü. Önizleme yoksa düz metin gösterilir. */
export function RichPreview({ cand, t, className = '' }) {
  if (cand.rich?.state !== 'ready') return null
  return <RichBlocks blocks={cand.rich.preview} t={t} className={className} />
}

/** Dokümanda kayıtlı görseller. Göremeyen ya da silinmiş dosya için ad yerine kısa not yazar. */
export function StoredImages({ projectId, ids = [], size = 'max-h-48' }) {
  const { t } = useLang()
  const [images, setImages] = useState({})
  const key = ids.join('|')
  useEffect(() => {
    let live = true
    setImages({})
    for (const id of key ? key.split('|') : [])
      richResolver.imageUrl(projectId, id).then((url) => {
        if (live) setImages((cur) => ({ ...cur, [id]: url }))
      })
    return () => {
      live = false
    }
  }, [projectId, key])
  if (!ids.length) return null
  return (
    <div className="flex flex-wrap gap-2">
      {ids.map((id, i) =>
        images[id] ? (
          <img
            key={id}
            src={images[id]}
            alt={`${t('imp.rev.kind.image')} ${i + 1}`}
            className={`max-w-full rounded border border-ui-line object-contain ${size}`}
          />
        ) : (
          <span key={id} className="text-xs text-ui-text-3">
            {t(id in images ? 'rich.image.unavailable' : 'chain.loading')}
          </span>
        ),
      )}
    </div>
  )
}

export default function RichConflict({ cand, projectId, images, disabled = false, onChoose }) {
  const { t } = useLang()
  const name = useId()
  const rich = cand.diff?.rich
  if (!rich) return null
  const picture = !cand.rich?.tables && cand.rich?.images > 0
  const choices = [
    { value: true, label: t(picture ? 'imp.rev.takeNewImage' : 'imp.rev.takeNew') },
    { value: false, label: t('imp.rev.keepOld') },
  ]
  const column = 'min-w-0 space-y-1.5 rounded border border-ui-line bg-ui-surface p-2'
  return (
    <div
      data-testid="rich-conflict"
      data-review={rich.review || ''}
      className="mt-2 space-y-2 rounded-md bg-ui-surface-2 p-2 text-[13px]"
    >
      <div className="grid gap-2 md:grid-cols-2">
        <section aria-label={t('imp.rev.inDoc')} className={column}>
          <h4 className="text-xs font-bold text-ui-text-2">{t('imp.rev.inDoc')}</h4>
          <RichBlocks blocks={rich.previousPreview} t={t} />
          <StoredImages projectId={projectId} ids={rich.previousImages} />
          {!rich.previousPreview?.length && !rich.previousImages?.length && (
            <p className="break-words text-ui-text-2">{cand.diff.previousText || '—'}</p>
          )}
        </section>
        <section aria-label={t('imp.rev.inFile')} className={column}>
          <h4 className="text-xs font-bold text-ui-text-2">{t('imp.rev.inFile')}</h4>
          {cand.rich?.state === 'ready' && cand.rich.preview?.length ? (
            <RichPreview cand={cand} t={t} />
          ) : (
            <p className="break-words text-ui-text-2">{cand.text}</p>
          )}
          {cand.rich?.images > 0 && <SourceCandidateImages candidate={cand} {...images} />}
        </section>
      </div>
      {rich.review === 'edited' ? (
        <fieldset disabled={disabled} className="space-y-1">
          <legend className="mb-1 text-ui-warn">{t('imp.rev.edited')}</legend>
          {choices.map((choice) => (
            <label key={String(choice.value)} className="flex items-center gap-2">
              <input
                type="radio"
                name={name}
                checked={cand.replaceRich === choice.value}
                onChange={() => onChoose(cand.id, choice.value)}
                data-testid={choice.value ? 'rich-take-new' : 'rich-keep-old'}
              />
              {choice.label}
            </label>
          ))}
        </fieldset>
      ) : (
        <p className={rich.review === 'partial' ? 'text-ui-warn' : 'text-ui-text-2'}>
          {t(rich.review === 'partial' ? 'imp.rev.partial' : 'imp.rev.replaced')}
        </p>
      )}
    </div>
  )
}
