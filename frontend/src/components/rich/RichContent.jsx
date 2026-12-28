import { useDiagramPreviews } from '../common/diagram/useDiagramPreviews.js'
import ReadingDiagram from './ReadingDiagram.jsx'
// ============================================================================
//  RichContent.jsx — Zengin metnin OKUMA çizimi (14 §2.3–2.5, §8, §13.1 adım 5).
//   - İç atıflar: kayıtlı metin değil, tek toplu çözümle gelen `KOD — Başlık` çipi; çip ilgili sayfaya
//     (?item=) gider. Çözülemeyenler nötr "erişilemeyen öğe" (başlık / kod sızmaz).
//   - Görseller: kimlik doğrulamalı rotadan Blob olarak alınır (düz <img src="/api/..."> yok).
//   - Dış bağlantılar: tıklanamaz metin + görünür adres; açmak için ayrı, onaylı eylem.
//   - Sözlük: tanınan terimler noktalı alt çizgiyle işaretlenir, üzerine gelince tanım görünür.
//  HTML sunucunun temizlediği biçimdedir (yeni HTML yolu yok); eski içerik aynen çizilir.
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useInRouterContext, useNavigate } from 'react-router-dom'
import { useRichProject } from '../../context/RichTextContext.js'
import { richResolver, collectRefs, hasRefs } from '../../utils/richResolver.js'
import { componentKeyOf } from '../../utils/permissions.js'
import { projectPath, specDocumentPath } from '../../utils/routes.js'
import { flatTextOf, mapPlainRange, markInkColors, wrapRanges } from '../../utils/richDom.js'
import { markListStyle } from '../../utils/listEditing.js'
import { ConfirmModal } from '../common/ConfirmModal.jsx'
import { useEntityOccurrences } from './glossaryOccurrences.jsx'
import { useT } from './useT.js'

/** Çözülmüş öğe -> uygulama içi yol. */
export function itemHref(pid, it) {
  const kind = it.entityType === 'testcase' ? 'test' : 'requirement'
  return `${projectPath(pid, componentKeyOf(kind, it.type))}?item=${encodeURIComponent(it.id)}`
}

export function docHref(pid, doc, node) {
  return specDocumentPath(pid, doc.id, { node: node?.id || null })
}

const MISSING_CLASS = 'rte-ref rte-ref-missing'

function makeChip(doc, { href, text, kind, id }) {
  const a = doc.createElement('a')
  a.className = 'rte-ref'
  a.setAttribute('href', href)
  a.setAttribute('data-ref-kind', kind)
  a.setAttribute('data-ref-id', id)
  a.textContent = text
  return a
}

function missingChip(doc, text) {
  const s = doc.createElement('span')
  s.className = MISSING_CLASS
  s.setAttribute('data-ref-missing', '1')
  s.textContent = text
  return s
}

/** Köke bağlı atıf / görsel / dış bağlantı düğümlerini çözüm sonucuna göre yeniden yazar. */
export function applyResolved(root, ctx) {
  const { pid, cache, t } = ctx
  const doc = root.ownerDocument
  for (const a of [...root.querySelectorAll('a[data-item-id]')]) {
    const id = a.getAttribute('data-item-id')
    const it = cache.items.get(id)
    if (!it) continue
    a.replaceWith(
      it.available
        ? makeChip(doc, {
            href: itemHref(pid, it),
            text: `${it.code} — ${it.title || ''}`.replace(/ — $/, ''),
            kind: 'item',
            id,
          })
        : missingChip(doc, t('rich.ref.unavailable')),
    )
  }
  for (const a of [...root.querySelectorAll('a[data-doc-id]')]) {
    const id = a.getAttribute('data-doc-id')
    const d = cache.documents.get(id)
    if (!d) continue
    const nodeId = a.getAttribute('data-node-id')
    const n = nodeId ? cache.nodes.get(nodeId) : null
    if (!d.available || (nodeId && !n?.available)) {
      a.replaceWith(missingChip(doc, t('rich.ref.unavailable')))
      continue
    }
    const text = n
      ? `${d.code} §${n.sectionNumber || ''} ${n.heading || ''}`.replace(/\s+/g, ' ').trim()
      : `${d.code} — ${d.title || ''}`.replace(/ — $/, '')
    a.replaceWith(makeChip(doc, { href: docHref(pid, d, n), text, kind: 'doc', id }))
  }
}

/** Dış bağlantıları tıklanamaz metne çevirir (adres görünür; açmak için ayrı düğme). */
export function neutralizeExternalLinks(root, t) {
  const doc = root.ownerDocument
  for (const a of [...root.querySelectorAll('a[href]')]) {
    if (a.classList.contains('rte-ref')) continue
    const url = a.getAttribute('href') || ''
    const wrap = doc.createElement('span')
    wrap.className = 'rte-ext'
    wrap.setAttribute('data-ext-url', url)
    const label = doc.createElement('span')
    label.textContent = a.textContent
    const shown = doc.createElement('span')
    shown.className = 'rte-ext-url'
    shown.textContent = ` ⟨${url}⟩`
    const open = doc.createElement('button')
    open.type = 'button'
    open.className = 'rte-ext-open'
    open.setAttribute('data-ext-open', url)
    open.setAttribute('title', t('rich.ext.open'))
    open.setAttribute('aria-label', `${t('rich.ext.open')}: ${url}`)
    open.textContent = '↗'
    wrap.append(label, shown, doc.createTextNode(' '), open)
    a.replaceWith(wrap)
  }
}

async function loadImages(root, pid, t, alive) {
  const imgs = [...root.querySelectorAll('img[data-file-id]')]
  await Promise.all(
    imgs.map(async (img) => {
      const id = img.getAttribute('data-file-id')
      img.classList.add('rte-img-loading')
      const url = await richResolver.imageUrl(pid, id)
      if (!alive()) return
      img.classList.remove('rte-img-loading')
      if (url) {
        img.setAttribute('src', url)
        if (!img.getAttribute('alt')) img.setAttribute('alt', '')
      } else {
        const s = img.ownerDocument.createElement('span')
        s.className = 'rte-img-missing'
        s.textContent = t('rich.image.unavailable')
        img.replaceWith(s)
      }
    }),
  )
}

/** Sözlük konumlarını (sunucu düz metni) DOM'a işler. */
export function applyGlossary(root, occ, terms, plainBefore, t) {
  // Yeniden çalışmada (StrictMode, geç gelen veri) önceki işaretler önce açılır.
  for (const g of [...root.querySelectorAll('.rte-gloss')]) g.replaceWith(...g.childNodes)
  root.normalize()
  if (!occ?.length) return []
  const flat = flatTextOf(root)
  const ranges = []
  for (const o of occ) {
    const m = mapPlainRange(flat, plainBefore, o.start, o.end, o.matched)
    if (m) ranges.push({ fs: m.fs, fe: m.fe, data: o })
  }
  return wrapRanges(flat, ranges, (o, doc) => {
    const s = doc.createElement('span')
    s.className = 'rte-gloss'
    s.setAttribute('data-term-id', o.termId)
    s.setAttribute('tabindex', '0')
    const term = terms.get(o.termId)
    s.setAttribute('aria-label', `${t('rich.gloss.term')}: ${term?.term || o.matched}`)
    return s
  })
}

export default function RichContent({
  html,
  plain = false,
  compact = false,
  onDiagramComments,
  minHeight = 0,
  entity = null,
  glossary = true,
  className = '',
  testId,
  emptyText = null,
}) {
  const t = useT()
  const pid = useRichProject()
  const ref = useRef(null)
  const inRouter = useInRouterContext()
  const navigate = inRouter ? useNavigate() : null // eslint-disable-line react-hooks/rules-of-hooks
  const [version, setVersion] = useState(0)
  const [pop, setPop] = useState(null)
  // Dış bağlantıyı açmak ayrı, açık bir kullanıcı eylemidir: uygulama içi onay penceresi (yerel diyalog yok).
  const [pendingUrl, setPendingUrl] = useState(null)
  const occ = useEntityOccurrences(entity, glossary && Boolean(entity))
  const empty = !html
  useDiagramPreviews(
    ref,
    Boolean(pid && typeof html === 'string' && html.includes('data-gitsis-diagram')),
  )

  // Atıf / görsel çözümü: kimlikler toplanır, TEK toplu çağrı (richResolver), sonra DOM yeniden yazılır.
  useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    let alive = true
    const refs = collectRefs(html)
    const plainBefore = flatTextOf(el).text
    markInkColors(el)
    markListStyle(el)
    neutralizeExternalLinks(el, t)
    const finish = (cache) => {
      if (!alive) return
      if (cache) applyResolved(el, { pid, cache, t })
      if (pid) loadImages(el, pid, t, () => alive)
      if (occ?.occurrences?.length) applyGlossary(el, occ.occurrences, occ.terms, plainBefore, t)
      setVersion((v) => v + 1)
    }
    if (pid && hasRefs({ ...refs, fileIds: [] })) {
      richResolver.request(pid, { ...refs, fileIds: [] }).then(
        (cache) => finish(cache),
        () => {
          // Çözülemedi (ağ): atıflar nötr gösterilir, sayfa bozulmaz.
          const doc = el.ownerDocument
          for (const a of [...el.querySelectorAll('a[data-item-id],a[data-doc-id]')])
            a.replaceWith(missingChip(doc, t('rich.ref.unavailable')))
          finish(null)
        },
      )
    } else finish(null)
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [html, pid, occ])

  const onClick = useCallback(
    (e) => {
      const chip = e.target.closest?.('a.rte-ref')
      if (chip) {
        e.preventDefault()
        const href = chip.getAttribute('href')
        if (navigate) navigate(href)
        else window.location.assign(href)
        return
      }
      const open = e.target.closest?.('[data-ext-open]')
      if (open) {
        e.preventDefault()
        setPendingUrl(open.getAttribute('data-ext-open'))
      }
    },
    [navigate],
  )

  const showPop = useCallback(
    (e) => {
      const g = e.target.closest?.('.rte-gloss')
      if (!g || !occ) return setPop(null)
      const term = occ.terms.get(g.getAttribute('data-term-id'))
      if (!term) return setPop(null)
      const r = g.getBoundingClientRect()
      setPop({ term, x: r.left, y: r.bottom + 4 })
    },
    [occ],
  )

  const base = compact
    ? 'rte-content text-[12px] [&.rte-content]:leading-snug text-ui-text'
    : plain
      ? 'rte-content prose-sm max-w-none text-[14px] leading-[22px] text-ui-text'
      : 'rte-content prose-sm max-w-none rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-200'
  return (
    <>
      <div
        ref={ref}
        data-testid={testId || 'rich-content'}
        data-rich-version={version}
        className={`${base} ${className}`}
        style={{ minHeight }}
        onClick={onClick}
        onMouseOver={showPop}
        onMouseOut={() => setPop(null)}
        onFocus={showPop}
        onBlur={() => setPop(null)}
        dangerouslySetInnerHTML={{
          __html: empty
            ? `<span class="text-slate-400">${emptyText || t('rte.empty')}</span>`
            : html,
        }}
      />
      {pid && typeof html === 'string' && html.includes('data-gitsis-diagram') && (
        <ReadingDiagram key={pid} root={ref} html={html} onComments={onDiagramComments} />
      )}
      <ConfirmModal
        open={Boolean(pendingUrl)}
        title={t('rich.ext.open')}
        message={t('rich.ext.confirm', { url: pendingUrl || '' })}
        confirmLabel={t('rich.ext.open')}
        tone="primary"
        onClose={() => setPendingUrl(null)}
        onConfirm={() => {
          window.open(pendingUrl, '_blank', 'noopener,noreferrer')
          setPendingUrl(null)
        }}
      />
      {pop &&
        createPortal(
          <div
            role="tooltip"
            data-testid="gloss-popover"
            className="fixed z-[80] max-w-xs rounded-lg border border-ui-line bg-ui-surface px-3 py-2 text-[13px] text-ui-text shadow-e3"
            style={{ left: Math.max(8, Math.min(pop.x, window.innerWidth - 328)), top: pop.y }}
          >
            <div className="font-bold">
              {pop.term.term}
              {pop.term.abbreviation && pop.term.abbreviation !== pop.term.term ? (
                <span className="ml-1 font-mono text-xs text-ui-text-3">
                  ({pop.term.abbreviation})
                </span>
              ) : null}
            </div>
            {pop.term.expansion && (
              <div className="text-xs text-ui-text-2">{pop.term.expansion}</div>
            )}
            <div className="mt-1 text-ui-text-2">{pop.term.definition || '—'}</div>
          </div>,
          document.body,
        )}
    </>
  )
}
