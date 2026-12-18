import { execFile } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const MiB = 1024 * 1024;
export const XLSX_LIMITS = Object.freeze({
  maxInputBytes: 20 * MiB,
  maxExpandedBytes: 100 * MiB,
  maxEntries: 8192,
  maxResultBytes: 32 * MiB,
  maxTextChars: 5_000_000,
  timeoutMs: 15_000,
  oldSpaceMiB: 192,
  dataBytes: 448 * MiB,
  maxConcurrent: 1,
  maxQueued: 6,
});

const entryPoint = fileURLToPath(new URL('./xlsxChild.js', import.meta.url));
const error = (message, code, status) => Object.assign(new Error(message), { code, status });
const elapsed = () => error('Excel işleme süresi sınırı aşıldı.', 'EXTRACT_LIMIT', 413);
const overBudget = () => error('Excel işleme boyut sınırı aşıldı.', 'EXTRACT_LIMIT', 413);
const busy = () => error('Excel işleme sırası şu anda dolu. Daha sonra tekrar deneyin.', 'XLSX_BUSY', 503);
const unavailable = () => error('Excel işlemi tamamlanamadı. Daha sonra tekrar deneyin.', 'XLSX_PROCESS_FAILED', 503);
const invalid = () => error('Excel dosyası okunamadı. Dosya bozuk olabilir.', 'XLSX_INVALID', 422);

function execute(mode, buffer, limits, timeoutMs, maxTextChars, childPath) {
  const linux = process.platform === 'linux';
  const nodeArgs = [
    `--max-old-space-size=${limits.oldSpaceMiB}`,
    '--max-semi-space-size=4',
    childPath,
    mode,
    limits.maxInputBytes,
    limits.maxExpandedBytes,
    limits.maxEntries,
    limits.maxResultBytes,
    maxTextChars,
  ].map(String);
  // Avoid V8's JIT code reservation under the Linux data limit. ExcelJS only needs JS.
  const command = linux ? '/usr/bin/prlimit' : process.execPath;
  const args = linux
    ? [`--data=${limits.dataBytes}`, '--core=0', '--', process.execPath, '--jitless', ...nodeArgs]
    : nodeArgs;
  // In particular, do not pass the API heap settings, preload hooks or credentials to the parser.
  const env = process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {};
  return new Promise((resolve, reject) => {
    const child = execFile(
      command,
      args,
      { env, timeout: timeoutMs, maxBuffer: limits.maxResultBytes, killSignal: 'SIGKILL', windowsHide: true },
      (failure, stdout) => {
        if (failure?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return reject(overBudget());
        if (failure) return reject(failure.killed ? elapsed() : unavailable());
        let result;
        try {
          result = JSON.parse(stdout);
        } catch {
          return reject(unavailable());
        }
        if (result?.ok === true && Object.hasOwn(result, 'value')) return resolve(result.value);
        if (result?.error === 'limit') return reject(overBudget());
        if (mode === 'requirement-table' && result?.error === 'table')
          return reject(error(result.message, result.code, result.status));
        if (result?.error === 'invalid') return reject(invalid());
        return reject(unavailable());
      },
    );
    // An early exit can close stdin while a write is pending. The exec callback
    // owns the outcome and runs after the child's streams have closed.
    child.stdin.on('error', () => {});
    child.stdin.end(buffer);
  });
}

export function createXlsxRunner({ limits: overrides, childPath = entryPoint } = {}) {
  const limits = { ...XLSX_LIMITS, ...overrides };
  const queue = [];
  let active = 0;

  function dispatch() {
    while (active < limits.maxConcurrent && queue.length > 0) {
      const job = queue.shift();
      clearTimeout(job.timer);
      const remaining = Math.ceil(job.deadline - performance.now());
      if (remaining <= 0) {
        job.reject(busy());
        continue;
      }
      active += 1;
      execute(job.mode, job.buffer, limits, remaining, job.maxTextChars, childPath)
        .then(job.resolve, job.reject)
        .finally(() => {
          active -= 1;
          dispatch();
        });
    }
  }

  return async (mode, buffer, opts = {}) => {
    if (buffer.byteLength > limits.maxInputBytes) throw overBudget();
    const timeoutMs = Math.min(opts.timeoutMs ?? limits.timeoutMs, limits.timeoutMs);
    // An exhausted processing budget is terminal. Only actual queue contention is retryable.
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw elapsed();
    if (active >= limits.maxConcurrent && queue.length >= limits.maxQueued) throw busy();
    const maxTextChars = Math.min(opts.maxTextChars ?? limits.maxTextChars, limits.maxTextChars);
    return new Promise((resolve, reject) => {
      const job = { mode, buffer, maxTextChars, deadline: performance.now() + timeoutMs, resolve, reject };
      job.timer = setTimeout(() => {
        queue.splice(queue.indexOf(job), 1);
        reject(busy());
      }, timeoutMs);
      queue.push(job);
      dispatch();
    });
  };
}

export const runXlsxTask = createXlsxRunner();
