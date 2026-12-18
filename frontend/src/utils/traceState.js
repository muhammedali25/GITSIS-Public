import { getModel } from './dataModelStore.js'
import { hasTestGap } from './verification.js'

export function traceStateOf(row, summary) {
  const s = summary || { parents: [], children: [], tests: [], expectsChildren: false }
  const isRequirement = getModel().itemType(row?.type)?.kind === 'requirement'
  const upCount = s.parents.length
  const downCount = s.children.length
  const testCount = s.tests.length
  const suspect =
    s.parents.some((x) => x.suspect) ||
    s.children.some((x) => x.suspect) ||
    s.tests.some((x) => x.suspect)
  return {
    up: {
      count: upCount,
      items: s.parents,
      missing: isRequirement && Boolean(s.expectsParents) && upCount === 0,
    },
    down: {
      count: downCount,
      items: s.children,
      missing: Boolean(isRequirement) && Boolean(s.expectsChildren) && downCount === 0,
    },
    tests: {
      count: testCount,
      items: s.tests,
      missing: Boolean(isRequirement) && hasTestGap(row, testCount),
    },
    suspect,
  }
}

/**
 * Kodların ORTAK öneki ("PRJ-REQ-") — iz çiplerinde kısaltma için. Yalnız en az iki
 * kod varsa ve ortak kısım '-' ile bitiyorsa döner; yoksa ''. Tam kod her zaman `title`'dadır.
 */
export function sharedCodePrefix(codes) {
  const list = (codes || []).filter(Boolean)
  if (list.length < 2) return ''
  let prefix = list[0]
  for (const c of list) {
    let i = 0
    while (i < prefix.length && i < c.length && prefix[i] === c[i]) i++
    prefix = prefix.slice(0, i)
    if (!prefix) return ''
  }
  const cut = prefix.lastIndexOf('-')
  return cut >= 2 ? prefix.slice(0, cut + 1) : ''
}
