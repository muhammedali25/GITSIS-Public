import { createHash } from 'node:crypto';

export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
export const fingerprint = (fields) => digest(JSON.stringify(fields));

export function matchJunitResults(cases, candidates, canExecute, fileLevel, cycleLevel) {
  const byCode = new Map(candidates.map((test) => [test.text_id, test]));
  const counts = {
    total: cases.length,
    ready: 0,
    unmatched: 0,
    ambiguous: 0,
    permissionDenied: 0,
    evidenceClearance: 0,
  };
  const hits = new Map();
  let minimumClearance = cycleLevel;
  const rows = cases.map((row) => {
    const matches = [byCode.get(row.externalId), byCode.get(row.name)].filter(Boolean);
    for (const match of matches) minimumClearance = Math.max(minimumClearance, match.clearanceLevel);
    const [test, other] = matches;
    let status;
    let target;
    if (!test) {
      status = 'unmatched';
    } else if (other && other.id !== test.id) {
      status = 'ambiguous';
    } else {
      target = {
        id: test.id,
        code: test.text_id,
        title: test.title,
        version: test.version,
        clearanceLevel: test.clearanceLevel,
      };
      status = !canExecute(test.type)
        ? 'permissionDenied'
        : fileLevel > test.clearanceLevel
          ? 'evidenceClearance'
          : 'ready';
      hits.set(test.id, (hits.get(test.id) || 0) + 1);
    }
    counts[status] += 1;
    return { ...row, status, ...(target ? { target } : {}) };
  });

  for (const row of rows) {
    if (row.target && hits.get(row.target.id) > 1) row.duplicate = true;
  }
  return { rows, counts, minimumClearance };
}
