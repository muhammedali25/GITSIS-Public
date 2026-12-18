// ============================================================================
//  useQualityJob.js — Toplu kalite işi (14 §4, §13.2 adım 1): başlat, ilerlemeyi yokla
//  (`GET /quality/jobs/:id`, done/total), iptal et. Projede çalışan iş varsa (409 QUALITY_JOB_RUNNING)
//  o işe bağlanılır. İş bitince `onDone(job)` çağrılır.
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import { cancelQualityJob, getQualityJob, startQualityJob } from '../../services/qualityService.js'

export const POLL_MS = 800
const isFinal = (j) => j && (j.state === 'done' || j.state === 'failed')

export function useQualityJob(projectId, { onDone, pollMs = POLL_MS } = {}) {
  const [job, setJob] = useState(null)
  const [error, setError] = useState(null)
  const timer = useRef(null)
  const alive = useRef(true)
  const doneRef = useRef(onDone)
  doneRef.current = onDone

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      clearTimeout(timer.current)
    }
  }, [])

  const poll = useCallback(
    (id) => {
      clearTimeout(timer.current)
      timer.current = setTimeout(async () => {
        try {
          const j = await getQualityJob(projectId, id)
          if (!alive.current) return
          setJob(j)
          if (isFinal(j)) doneRef.current?.(j)
          else poll(id)
        } catch (e) {
          if (alive.current) setError(e)
        }
      }, pollMs)
    },
    [projectId, pollMs],
  )

  const start = useCallback(
    async (body) => {
      setError(null)
      try {
        const j = await startQualityJob(projectId, body)
        if (!alive.current) return j
        setJob(j)
        if (isFinal(j)) doneRef.current?.(j)
        else poll(j.id)
        return j
      } catch (e) {
        if (e?.code === 'QUALITY_JOB_RUNNING' && e.data?.job) {
          setJob(e.data.job)
          poll(e.data.job.id)
          setError(e)
          return e.data.job
        }
        setError(e)
        return null
      }
    },
    [projectId, poll],
  )

  const cancel = useCallback(async () => {
    if (!job) return
    try {
      await cancelQualityJob(projectId, job.id)
    } catch (e) {
      setError(e)
    }
  }, [projectId, job])

  const running = Boolean(job) && !isFinal(job)
  const percent = job && job.total > 0 ? Math.min(100, Math.round((job.done / job.total) * 100)) : 0
  return { job, error, start, cancel, running, percent }
}
