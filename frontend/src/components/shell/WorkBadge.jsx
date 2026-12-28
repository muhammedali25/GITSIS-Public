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

// Only aggregate counters that have a destination in this user's menu. `extra` names
// counters shown on this row because their page has no menu entry of its own.
// The number is the waiting work, or the unread notifications when nothing is
// waiting, so the two are never summed. Anything unread fills the badge.
export function groupBadge(items, badges, extra = []) {
  const keys = new Set([...items.map((item) => item.id), ...extra])
  const visible = [...keys].map((key) => badges[key]).filter((b) => b?.count > 0)
  if (!visible.length) return null
  const pending = visible.filter((b) => !b.unread)
  return {
    count: (pending.length ? pending : visible).reduce((sum, b) => sum + b.count, 0),
    unread: pending.length < visible.length,
    title: visible.map((b) => b.title).join(' · '),
  }
}

// `corner` is the collapsed menu, where only the icon is left to hold the number.
export default function WorkBadge({ value, parent = false, corner = false }) {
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
      data-unread={unread ? 'true' : 'false'}
      className={`${corner ? 'gx-rail-corner' : 'gx-work-count'} ${unread ? 'bg-ui-accent text-ui-accent-fg' : 'bg-ui-surface-3 text-ui-text-2'} ${pops ? 'gx-pop' : ''}`}
    >
      <span aria-hidden="true">{count > 99 ? '99+' : count}</span>
      <span className="sr-only">{title}</span>
    </span>
  )
}
