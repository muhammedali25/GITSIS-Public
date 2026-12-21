import { prefersReducedMotion } from '../../utils/motion.js'
import './run-steps.css'

// Only consecutive passes advance the line. Historical rows can omit steps.
export function runSteps(results, live = false) {
  let passed = 0
  while (results[passed]?.result === 'Passed' && (results[passed].index ?? passed) === passed)
    passed++
  const stop = results.findIndex(({ result }) => result === 'Failed' || result === 'Blocked')
  const motion = live && !prefersReducedMotion()
  return (i) => ({
    'data-run-path': i === stop ? results[i].result : i < passed ? 'Passed' : 'waiting',
    'data-run-connect': (i < passed && (results[i + 1]?.index ?? i + 1) === i + 1) || undefined,
    'data-run-move': (motion && (i < passed || i === stop)) || undefined,
  })
}
