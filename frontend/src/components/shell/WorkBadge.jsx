import { useEffect, useRef, useState } from 'react'

export function workBadges(t, pending, unread) {
  return {
    review:
      pending > 0 ? { count: Number(pending), title: t('ovv.rail.pending', { n: pending }) } : null,
    notifications:
      unread > 0
        ? {
            count: Number(unread),
            title: t('review.notif.bellUnread', { n: unread }),
            unread: true,
          }
        : null,
  }
}

// Only aggregate counters that have a destination in this user's menu.
export function groupBadge(items, badges) {
  const visible = items.map((item) => badges[item.id]).filter((b) => b?.count > 0)
  if (!visible.length) return null
  return {
    count: visible.reduce((sum, b) => sum + b.count, 0),
    unread: visible.some((b) => b.unread),
    title: visible.map((b) => b.title).join(' · '),
  }
}

export default function WorkBadge({ value, parent = false }) {
  const { count, title, unread } = value
  const prev = useRef(count)
  const [pops, setPops] = useState(0)
  useEffect(() => {
    if (prev.current !== count) {
      prev.current = count
      setPops((n) => n + 1)
    }
  }, [count])
  return (
    <span
      key={pops}
      title={title}
      data-testid={parent ? 'rail-pending-badge' : undefined}
      className={`${parent ? 'gx-rail-count' : 'gx-work-count'} ${unread ? 'bg-ui-err text-white' : 'bg-ui-warn-bg text-ui-warn'} ${pops ? 'gx-pop' : ''}`}
    >
      <span aria-hidden="true">{count > 99 ? '99+' : count}</span>
      <span className="sr-only">{title}</span>
    </span>
  )
}
