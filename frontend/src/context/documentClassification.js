import { createContext, useContext } from 'react'
import { CLEARANCE_LEVELS } from '../utils/clearance.js'

export const ClassificationProject = createContext(null)
export const DEFAULT_DOCUMENT_CLASSES = { levels: CLEARANCE_LEVELS, defaultLevel: 1 }

// Neither standalone dialogs nor a project switch should inherit a different project's choices.
export function useDocumentClasses(projectId) {
  const project = useContext(ClassificationProject)
  return project && projectId === project.id ? (project.documentClassification ?? null) : null
}
