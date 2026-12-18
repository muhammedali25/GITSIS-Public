import {
  JOB_LEASE_MS,
  claimProjectJob,
  jobCancelled,
  renewProjectJobLease,
  retryableProjectJob,
  settleProjectJob,
} from './projectJobQueue.js';

const BACKOFF = [1000, 5000, 30_000, 60_000];
const isStop = (error) => ['JOB_CANCELLED', 'JOB_LEASE_LOST'].includes(error?.code);
const codePattern = /^[A-Z][A-Z0-9_]{1,80}$/;

function startHeartbeat(db, job, leaseMs, aborter) {
  let stopped = false;
  let timer;
  let active;
  const delay = Math.max(10, Math.floor(leaseMs / 3));
  const schedule = () => {
    if (stopped || aborter.signal.aborted) return;
    timer = setTimeout(() => {
      active = renewProjectJobLease(db, job, { leaseMs })
        .catch((error) => aborter.abort(error))
        .finally(schedule);
    }, delay);
    timer.unref?.();
  };
  schedule();
  return async () => {
    stopped = true;
    clearTimeout(timer);
    await active;
  };
}

/** Claim and process one job. A handler commits its success inside a fenced transaction. */
export async function processProjectJob(db, handlers, { leaseMs = JOB_LEASE_MS, id } = {}) {
  const job = await claimProjectJob(db, Object.keys(handlers), { leaseMs, id });
  if (!job) return null;
  const handler = handlers[job.kind];
  const aborter = new AbortController();
  const stopHeartbeat = startHeartbeat(db, job, leaseMs, aborter);
  try {
    if (job.cancelled) throw jobCancelled();
    if (job.exhausted) throw Object.assign(new Error('İş deneme sınırına ulaştı.'), { code: 'JOB_ATTEMPTS_EXHAUSTED' });
    const completed = await handler.run(job, aborter.signal);
    if (completed?.state !== 'done')
      throw Object.assign(new Error('İş sonucu kaydedilmedi.'), { code: 'JOB_HANDLER_INCOMPLETE' });
    return { id: job.id, kind: job.kind, state: 'done' };
  } catch (error) {
    const interrupted = isStop(aborter.signal.reason) ? aborter.signal.reason : error;
    if (interrupted?.code === 'JOB_LEASE_LOST') return { id: job.id, kind: job.kind, state: 'lost' };
    const cancelled = interrupted?.code === 'JOB_CANCELLED';
    const retry = !cancelled && job.attempt < job.maxAttempts && retryableProjectJob(interrupted);
    const failure = handler.errorCode?.(interrupted) ?? 'JOB_FAILED';
    const outcome = {
      state: cancelled ? 'cancelled' : retry ? 'retry' : 'failed',
      errorCode: codePattern.test(failure) ? failure : 'JOB_FAILED',
      delayMs: retry ? BACKOFF[Math.min(job.attempt - 1, BACKOFF.length - 1)] : 0,
    };
    const transaction = handler.transaction ?? ((effect) => db.$transaction(effect));
    try {
      const result = await transaction(
        (tx) => settleProjectJob(tx, job, outcome, (row, state, code) => handler.failure?.(tx, row, state, code)),
        job,
      );
      return { id: job.id, kind: job.kind, state: result.state };
    } catch (settleError) {
      if (settleError?.code === 'JOB_LEASE_LOST') return { id: job.id, kind: job.kind, state: 'lost' };
      throw settleError;
    }
  } finally {
    await stopHeartbeat();
  }
}

/** Independent polling loop. Queue work does not block SMTP or other periodic tasks. */
export function startProjectJobWorker(
  db,
  handlers,
  { concurrency = 2, intervalMs = 1000, beforeClaim, onError = () => {} } = {},
) {
  let stopped = false;
  const active = new Set();
  const tick = () => {
    if (stopped) return;
    while (active.size < concurrency) {
      const slot = Promise.resolve()
        .then(() => beforeClaim?.(db))
        .then(() => (stopped ? null : processProjectJob(db, handlers)))
        .catch((error) => onError({ code: codePattern.test(error?.code ?? '') ? error.code : 'JOB_FAILED' }))
        .finally(() => active.delete(slot));
      active.add(slot);
    }
  };
  const timer = setInterval(tick, intervalMs);
  timer.unref?.();
  tick();
  return {
    wake: tick,
    stop: () => {
      stopped = true;
      clearInterval(timer);
      return Promise.allSettled([...active]);
    },
  };
}
