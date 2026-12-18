import { useLayoutEffect, useRef, useState } from 'react'
import {
  getQualityCandidateScan,
  startQualityCandidateScan,
} from '../../../services/qualityCandidateService.js'

const pending = (job) => job?.state === 'queued' || job?.state === 'running'

export default function useQualityCandidateScan(projectId, documentId, actorId, onDone) {
  const [job, setJob] = useState(null)
  const [starting, setStarting] = useState(false)
  const begin = useRef(null)
  useLayoutEffect(() => () => begin.current?.abort(), [])

  useLayoutEffect(() => {
    if (!pending(job)) return undefined
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const next = await getQualityCandidateScan(projectId, job.id, {
          signal: controller.signal,
          expectedActorId: actorId,
        })
        if (controller.signal.aborted) return
        setJob(next)
        if (next.state === 'done') onDone()
      } catch (error) {
        if (!controller.signal.aborted && !error?.actorChanged) setJob({ state: 'failed' })
      }
    }, 750)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [actorId, projectId, job, onDone])

  return {
    job,
    busy: starting || pending(job),
    start: async () => {
      if (begin.current || pending(job)) return
      const controller = new AbortController()
      begin.current = controller
      setStarting(true)
      setJob(null)
      try {
        const next = await startQualityCandidateScan(projectId, documentId, {
          signal: controller.signal,
          expectedActorId: actorId,
        })
        if (controller.signal.aborted) return
        setJob(next)
        if (next.state === 'done') onDone()
      } catch (error) {
        if (!controller.signal.aborted && !error?.actorChanged) setJob({ state: 'failed' })
      } finally {
        if (!controller.signal.aborted) {
          begin.current = null
          setStarting(false)
        }
      }
    },
  }
}
