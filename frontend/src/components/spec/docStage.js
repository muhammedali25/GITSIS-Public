import { versionNumber } from '../../utils/docRevision.js'
export const stages = [
  'draft',
  'review',
  'review_comments',
  'review_closed',
  'reviewed',
  'control',
  'control_comments',
  'control_closed',
  'checked',
  'preparing',
  'approval',
  'approved',
  'publishing',
  'published',
  'obsolete',
]
export function stageOf(doc) {
  if (stages.includes(doc.milestone)) return doc.milestone
  const code = doc.displayStatus || doc.status || 'draft'
  return code === 'in_review' ? 'approval' : code
}
export function stageText(stage, t) {
  return t(stages.includes(stage) ? 'docStage.' + stage : 'spec.status.' + stage)
}
export function documentVersion(doc) {
  return versionNumber(doc.versionLabel || doc.baseline?.label)
}
export const comparisonSearch = (id) =>
  'doc=' + encodeURIComponent(id) + '&view=history&compare=versions'
