import { acceptsIngestion, isDedicatedType, isListedType } from '../../utils/docTypeFeatures.js'

export function isTestTarget(type) {
  return (
    type?.authoringPurpose === 'test' ||
    type?.role === 'test-description' ||
    (type?.nodeKinds?.includes('testItem') && !type.nodeKinds.includes('requirement'))
  )
}

// An omitted typeKey creates a dedicated requirement type only when the entire
// catalog is empty or dedicated. A filtered-out shared type still counts.
export function newImportTargets(catalog) {
  const onDemand = Array.isArray(catalog) && catalog.every(isDedicatedType)
  const types = (catalog || []).filter(
    (type) =>
      type?.key &&
      type.isActive &&
      !type.generated &&
      !isDedicatedType(type) &&
      isListedType(type) &&
      acceptsIngestion(type) &&
      !isTestTarget(type) &&
      !['test-plan', 'report'].includes(type.role) &&
      (!type.authoringPurpose || type.authoringPurpose === 'requirement') &&
      !type.testTypes?.length &&
      (!type.nodeKinds?.length ||
        (type.nodeKinds.includes('requirement') && !type.nodeKinds.includes('testItem'))),
  )
  return { types, onDemand }
}
