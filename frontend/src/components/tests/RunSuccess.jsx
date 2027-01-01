import { motionDuration, sure } from '../../utils/motionTempo.js'
import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useApp } from '../../context/AppContext.jsx'
import { ClassificationProject } from '../../context/documentClassification.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { getSnapshot } from '../../utils/dataModelStore.js'
import { prefersReducedMotion } from '../../utils/motion.js'
import { coffeeDemo } from '../spec/coffeeScene.js'
import './run-success.css'

const RunRecorded = createContext(null)

// The page owns the result across batch row changes, tab changes and modal dismissal.
export function RunSuccessHost({ children }) {
  const { recorded, feedback } = useRunSuccess()
  return (
    <RunRecorded.Provider value={recorded}>
      {children}
      {feedback}
    </RunRecorded.Provider>
  )
}

function completeList(app, project, auth) {
  const { testCases, projectId, loadedProjectId, listTruncated, loading, loadError } = app
  if (
    !projectId ||
    project?.id !== projectId ||
    loadedProjectId !== projectId ||
    loading ||
    loadError ||
    listTruncated?.testCases ||
    testCases?.truncated ||
    !Array.isArray(testCases) ||
    !testCases.length ||
    project._count?.testCases !== testCases.length ||
    auth.accessStatus !== 'ready' ||
    auth.projectAccess?.projectId !== projectId
  )
    return false
  const source = getSnapshot()
  if (source?.pid !== projectId || source.loading || source.error || !source.model) return false
  const types = source.model.testTypes({ active: false })
  return (
    types.length > 0 &&
    types.every((type) => {
      const component = source.model.componentOf(type)
      return component && auth.can('read', component)
    })
  )
}

// The caller's closure still has the pre-save collection. Require a different, refreshed
// collection with exactly the same tests and versions before displaying any success.
export function completionReceipt(before, result, projectId) {
  const { run, testCase, applied, replayed } = result || {}
  if (replayed || !before?.length) return null
  const changed = new Set()
  if (run) {
    if (
      !run.id ||
      run.projectId !== projectId ||
      run.stale !== false ||
      run.result !== 'Passed' ||
      !run.testCaseId ||
      run.testCaseId !== testCase?.id ||
      testCase?.projectId !== projectId ||
      testCase.verificationStatus !== 'Passed' ||
      run.testVersion !== testCase.version ||
      !Array.isArray(run.stepResults) ||
      run.stepResults.some((step) => step?.result !== 'Passed')
    )
      return null
    changed.add(run.testCaseId)
  } else {
    if (!Array.isArray(applied)) return null
    for (const row of applied) if (row.runId && row.testCaseId) changed.add(row.testCaseId)
  }
  const missing = before.filter((test) => test.verificationStatus !== 'Passed')
  if (!missing.length || missing.some((test) => !changed.has(test.id))) return null
  if (run && missing[0].version !== run.testVersion) return null
  const versions = new Map(before.map((test) => [test.id, test.version]))
  return versions.size === before.length ? { projectId, versions } : null
}

export function allPassed(receipt, tests) {
  if (
    !receipt ||
    !Array.isArray(tests) ||
    !tests.length ||
    tests.truncated ||
    receipt.versions.size !== tests.length
  )
    return false
  const remaining = new Map(receipt.versions)
  return tests.every(
    (test) =>
      test.projectId === receipt.projectId &&
      !test.deletedAt &&
      test.id &&
      test.verificationStatus === 'Passed' &&
      Number.isInteger(test.version) &&
      remaining.get(test.id) === test.version &&
      remaining.delete(test.id),
  )
}

export function useRunSuccess() {
  const parent = useContext(RunRecorded)
  const app = useApp()
  const auth = useSafeAuth()
  const project = useContext(ClassificationProject)
  const [receipt, setReceipt] = useState(null)
  function recorded(result) {
    setReceipt(
      completeList(app, project, auth)
        ? completionReceipt(app.testCases, result, app.projectId)
        : null,
    )
  }
  const passed = useMemo(() => allPassed(receipt, app.testCases), [receipt, app.testCases])
  const success = passed && completeList(app, project, auth)
  useEffect(() => {
    if (!receipt) return
    if (!success) {
      setReceipt(null)
      return
    }
    // Modern'de canlandırma 1,5 sn'dir; hareket azaltılmışsa yazı eskisi kadar okunur.
    const short = document.documentElement.dataset.palette === 'modern' && !prefersReducedMotion()
    const timer = setTimeout(() => setReceipt(null), short ? sure(1500) : motionDuration(3100))
    return () => clearTimeout(timer)
  }, [receipt, success])
  return {
    recorded: parent || recorded,
    feedback: success
      ? createPortal(<RunSuccess coffee={coffeeDemo(project)} />, document.body)
      : null,
  }
}

function RunSuccess({ coffee }) {
  const { lang } = useLang()
  return (
    <div role="status" className="run-success" data-animate={!prefersReducedMotion()}>
      <svg
        width="54"
        height="54"
        viewBox="0 0 54 54"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {coffee ? (
          <>
            <path d="M39 22h4c10 0 6 13-4 13M6 46h40" />
            <path
              className="run-success-fill"
              fill="currentColor"
              stroke="none"
              d="M11 24q7-2 13 0t13 0v5q0 12-13 12T11 29z"
            />
            <path d="M8 19h32v10q0 15-16 15T8 29z" />
            <g className="run-success-steam">
              <path d="M16 14c4-5-4-5 0-10" />
              <path d="M24 14c4-5-4-5 0-10" />
              <path d="M32 14c4-5-4-5 0-10" />
            </g>
          </>
        ) : (
          <>
            <circle cx="27" cy="27" r="18" opacity=".4" />
            <path className="run-success-tick" d="m18 27 6 6 12-13" pathLength="1" />
          </>
        )}
      </svg>
      {lang === 'en' ? 'All project tests passed.' : 'Projedeki tüm testler geçti.'}
    </div>
  )
}
