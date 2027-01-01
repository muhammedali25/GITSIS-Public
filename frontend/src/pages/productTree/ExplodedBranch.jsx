import { useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import Modal from '../../components/common/Modal.jsx'
import { Button } from '../../components/ui/index.js'
import { motionAllowed } from './treeMotion.js'
import './branchMotion.css'

const PAGE_SIZE = 6
const lanes = [[2], [1, 3], [1, 2, 3]]

// Keep the selected assembly at the centre. The canvas and its zoom stay mounted underneath.
export default function ExplodedBranch({ tree, item, onClose, onOpen }) {
  const { t } = useLang()
  const en = t('lang.code') === 'en'
  const [page, setPage] = useState(0)
  const [unpack, setUnpack] = useState(motionAllowed)
  const goTo = (next) => {
    setUnpack(motionAllowed())
    setPage(next)
  }
  const children = tree.childrenOf(item.id)
  const pages = Math.max(1, Math.ceil(children.length / PAGE_SIZE))
  const current = Math.min(page, pages - 1)
  const offset = current * PAGE_SIZE
  const parts = children.slice(offset, offset + PAGE_SIZE)
  const cards = parts.map((part, i) => {
    const right = i % 2 === 1
    const count = right ? Math.floor(parts.length / 2) : Math.ceil(parts.length / 2)
    const lane = lanes[count - 1][Math.floor(i / 2)]
    const key = tree.keyOf?.(part.id) ?? part.id
    const delay = `${i * 32}ms`
    return { key, part, right, lane, y: 100 * lane - 50, delay }
  })
  const label = (part) => [part.partNo, part.name].filter(Boolean).join(' · ')
  return (
    <Modal
      open
      onClose={onClose}
      maxWidth="max-w-4xl"
      title={en ? 'Exploded view' : 'Patlatılmış görünüm'}
      subtitle={
        en ? 'Select a part to open its details.' : 'Ayrıntılarını açmak için bir parça seçin.'
      }
      footer={<Button onClick={onClose}>{t('common.close')}</Button>}
    >
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-ui-text-2">
        <span role="status" className="mr-auto tabular-nums">
          {en ? 'Parts' : 'Parçalar'} · {parts.length ? offset + 1 : 0}–{offset + parts.length} /{' '}
          {children.length}
        </span>
        {pages > 1 && (
          <>
            <Button size="sm" disabled={!current} onClick={() => goTo(current - 1)}>
              {en ? 'Previous' : 'Önceki'}
            </Button>
            <Button size="sm" disabled={current + 1 >= pages} onClick={() => goTo(current + 1)}>
              {en ? 'Next' : 'Sonraki'}
            </Button>
          </>
        )}
      </div>
      <div
        className="pt-exploded"
        data-play={unpack || undefined}
        data-paged={pages > 1 || undefined}
        onAnimationEnd={(event) => {
          // Son parça en geç açılan sıradadır. Sonraki veri ve ekran değişikliklerinde tekrarlama.
          if (event.target === event.currentTarget.lastElementChild) setUnpack(false)
        }}
      >
        <svg aria-hidden="true" viewBox="0 0 1000 300" preserveAspectRatio="none">
          {/* %31 / %26 / %31 sütunların karşılıklı kenarlarını bağla. */}
          {cards.map(({ key, right, y, delay }) => (
            <path
              key={key}
              pathLength="1"
              style={{ '--pt-delay': delay }}
              d={
                right
                  ? `M630 150 C660 150 660 ${y} 690 ${y}`
                  : `M370 150 C340 150 340 ${y} 310 ${y}`
              }
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
        <div
          className="pt-assembly min-w-0 rounded-xl border border-ui-accent bg-ui-accent-soft p-3 text-center text-ui-accent-soft-fg shadow-e1"
          title={label(item)}
        >
          <div className="truncate font-mono text-xs">{item.partNo}</div>
          <div className="line-clamp-3 text-sm font-semibold [overflow-wrap:anywhere]">
            {item.name}
          </div>
        </div>
        {cards.map(({ key, part, right, lane, delay }) => (
          <button
            key={key}
            type="button"
            onClick={() => onOpen(part.id)}
            style={{
              '--lane': lane,
              '--side': right ? 3 : 1,
              '--pt-offset': right ? '-111.29%' : '111.29%',
              '--pt-rise': `${(2 - lane) * 6.5}rem`,
              '--pt-delay': delay,
            }}
            className="ui-focus min-w-0 rounded-lg border border-ui-line bg-ui-surface p-3 text-left shadow-e1 hover:border-ui-accent"
            title={label(part)}
          >
            <span className="block truncate font-mono text-xs text-ui-text-3">{part.partNo}</span>
            <span className="line-clamp-2 text-[13px] font-semibold text-ui-text [overflow-wrap:anywhere]">
              {part.name}
            </span>
          </button>
        ))}
      </div>
    </Modal>
  )
}
