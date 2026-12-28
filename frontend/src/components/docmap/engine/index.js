// ============================================================================
//  index.js — Belge Haritası motoru: geometri, otomatik yerleşim ve grafik yardımcıları.
// ============================================================================
export {
  NODE_W,
  NODE_H,
  GRID,
  MIN_ZOOM,
  MAX_ZOOM,
  snap,
  nodeRect,
  ports,
  edgePath,
  bowPath,
  edgePathToPoint,
  hitNode,
  boundsOf,
  fitView,
  zoomAt,
  screenToWorld,
  worldToScreen,
} from './geometry.js'
export { layoutDocuments, overlapsAny, placeNew, separateOverlaps } from './autoLayout.js'
export { wouldCycle, neighbours, linkKey, isStructuralKind, chainOf } from './graph.js'
