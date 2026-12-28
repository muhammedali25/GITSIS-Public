import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { readPref, writePref } from '../../utils/uiPrefs.js'
import { NODE_W, edgePath, nodeRect } from './engine/index.js'
import { laneMap } from './mapMath.js'
import { ANN_LIMIT, frameMembers } from './mapTools.js'

// Geometry is independent of visibility. A toggle or link update should not
// run every frame's containment check against the entire map again.
function measureFrames(frames, positions, byId) {
  const measured = []
  for (const frame of frames) {
    const members = frameMembers(frame, positions)
    let tight = false
    for (const [id, point] of members) {
      if (!byId.has(id)) members.delete(id)
      else if (point.y < frame.y + 38 && point.x + NODE_W > frame.x + frame.w - 104) tight = true
    }
    if (!members.size) continue
    measured.push({
      frame,
      key: 'frame:' + frame.id,
      at: { x: frame.x + frame.w - NODE_W, y: frame.y },
      members,
      tight,
    })
  }
  return measured
}

// Projection only. Original documents, positions and links remain the inputs to
// persistence, history, export and impact analysis. Overlaps have a single owner.
function projectFrames(measured, folded, byId, links) {
  const owners = new Map()
  const groups = new Map()
  for (const item of measured) {
    const group = {
      ...item,
      folded: folded.has(item.frame.id),
      count: 0,
      internal: 0,
      warnings: 0,
    }
    groups.set(item.frame.id, group)
    if (!group.folded) continue
    for (const id of item.members.keys()) {
      if (owners.has(id)) continue
      owners.set(id, group)
      group.count++
    }
  }
  // A card owned by another stack has no visible element to move. Keep full
  // membership on folded frames so search can still reveal all overlapping frames.
  if (owners.size) {
    for (const [id, group] of groups) {
      if (group.folded) continue
      let visible
      for (const key of group.members.keys()) {
        if (!owners.has(key)) continue
        visible ??= new Map(group.members)
        visible.delete(key)
      }
      if (!visible) continue
      if (!visible.size) groups.delete(id)
      else group.members = visible
    }
  }
  const visibleLinks = []
  const lanes = []
  for (const link of links) {
    const { fromDocumentId: from, toDocumentId: to } = link
    if (!byId.has(from) || !byId.has(to)) continue
    const source = owners.get(from)
    const target = owners.get(to)
    if (source && source === target) {
      source.internal++
      if (Number(link.suspect) > 0) source.warnings++
      continue
    }
    visibleLinks.push(link)
    if (source || target) {
      lanes.push({
        id: link.id,
        fromDocumentId: source?.key ?? from,
        toDocumentId: target?.key ?? to,
      })
    } else lanes.push(link)
  }
  return { owners, groups, visibleLinks, lanes: laneMap(lanes) }
}

export function deckPositions(positions, owners) {
  if (!owners.size) return positions
  const result = new Map()
  for (const [id, point] of positions) {
    const deck = owners.get(id)
    if (deck) result.set(deck.key, deck.at)
    else result.set(id, point)
  }
  return result
}

const prefOf = (projectId) => `dmFoldedFrames:${projectId}`

/** Kullanıcının katladığı çerçeveler. Kart yerleşimi de bunu okur (`settleOutside`). */
export function useFoldedFrames(userId, projectId) {
  return useState(() => {
    const saved = userId && projectId ? readPref(userId, prefOf(projectId), []) : []
    return new Set(Array.isArray(saved) ? saved.slice(0, ANN_LIMIT) : [])
  })
}

export function useFrameDecks({
  userId,
  projectId,
  folded,
  setFolded,
  frames,
  positions,
  byId,
  links,
  edgeCache,
}) {
  const pref = prefOf(projectId)
  const preferred = useRef(folded)
  const measured = useMemo(() => measureFrames(frames, positions, byId), [frames, positions, byId])
  const projection = useMemo(
    () => projectFrames(measured, folded, byId, links),
    [measured, folded, byId, links],
  )
  // Opening remounts the real cards and replaces the route cache during render.
  // Keep the displayed curves only until FrameDeck's layout effect has read them.
  const opening = useRef(null)
  useLayoutEffect(() => {
    opening.current = null
  }, [projection])

  // Resolve both ends once, including lanes shared with other folded frames.
  // The open paths are the actual curves being displayed, with obstacle detours.
  const previewFold = useCallback(
    (group) => {
      const id = group.frame.id
      const previous = opening.current
      const cached =
        previous?.id === id && previous.measured === measured && previous.links === links
          ? previous
          : null
      const closed =
        cached?.projection || projectFrames(measured, new Set(folded).add(id), byId, links)
      let obstacles
      const point = (key) => closed.owners.get(key)?.at || positions.get(key)
      const routes = new Map()
      for (const link of projection.visibleLinks) {
        const { fromDocumentId: from, toDocumentId: to } = link
        const open = edgeCache.current.get(link.id)
        if (!open) continue
        const internal =
          closed.owners.has(from) && closed.owners.get(from) === closed.owners.get(to)
        const a = point(from)
        const b = point(to)
        let end = null
        if (!internal) {
          end = cached?.edges.get(link.id)?.ep
          if (!end) {
            obstacles ??= Array.from(deckPositions(positions, closed.owners).values(), nodeRect)
            end = edgePath(nodeRect(a), nodeRect(b), obstacles, { lane: closed.lanes.get(link.id) })
          }
        }
        if (end?.d === open.ep.d && !group.members.has(from) && !group.members.has(to)) continue
        routes.set(String(link.id), { from, to, open, end, a, b })
      }
      return { cover: closed.groups.get(id), routes }
    },
    [measured, folded, byId, links, positions, projection, edgeCache],
  )
  const toggle = useCallback(
    (group) => {
      const update = (previous) => {
        const next = new Set(frames.filter((f) => previous.has(f.id)).map((f) => f.id))
        if (group.folded) next.delete(group.frame.id)
        else next.add(group.frame.id)
        return next
      }
      opening.current = group.folded
        ? { id: group.frame.id, measured, links, projection, edges: new Map(edgeCache.current) }
        : null
      setFolded(update)
      preferred.current = update(preferred.current)
      if (userId && projectId) writePref(userId, pref, [...preferred.current])
    },
    [frames, userId, projectId, pref, setFolded, measured, links, projection, edgeCache],
  )

  // Search, arrival and impact may need a hidden card. Reveal every overlapping
  // frame for this visit without overwriting the explicit view preference.
  const revealMembers = useCallback(
    (ids) => {
      if (!projection.owners.size) return false
      const reveal = []
      for (const group of projection.groups.values()) {
        if (!group.folded) continue
        for (const id of group.members.keys()) {
          if (!ids.has(id)) continue
          reveal.push(group.frame.id)
          break
        }
      }
      if (!reveal.length) return false
      setFolded((previous) => {
        const next = new Set(previous)
        for (const id of reveal) next.delete(id)
        return next
      })
      return true
    },
    [projection, setFolded],
  )
  return { ...projection, toggle, revealMembers, previewFold }
}
