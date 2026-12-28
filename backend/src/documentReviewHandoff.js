// A deadline only closes contributions. Both paths need explicit, current
// responses from the roster and no unresolved conversations. Never consume
// handoff evidence sent by a browser.
export function roundComplete(roster, hash, done, open) {
  return Boolean(
    hash &&
    !open &&
    roster?.length &&
    roster.every(
      (id) =>
        done &&
        Object.hasOwn(done, id) &&
        done[id]?.contentHash === hash &&
        ['none', 'commented'].includes(done[id]?.answer),
    ),
  );
}

// Display only. Completing a round does not advance the approval workflow.
export function reviewMilestone(stage, ready, open) {
  if (!ready || !['review', 'control'].includes(stage)) return stage;
  if (open) return stage + '_comments';
  return stage === 'review' ? 'reviewed' : 'checked';
}

export function externalHandoff(flow, hash, evidence) {
  if (!flow || !evidence || !['review', 'control'].includes(flow.stage)) return false;
  const roster = flow.stage === 'review' ? flow.reviewerIds : flow.controllerIds;
  return Boolean(
    flow.documentId &&
    flow.documentId === evidence.documentId &&
    flow.stage === evidence.stage &&
    flow.revision === evidence.revision &&
    evidence.pendingEvents === 0 &&
    evidence.open === 0 &&
    (flow.stage !== 'control' || evidence.reviewedHash === hash) &&
    roundComplete(roster, hash, evidence.done, evidence.open),
  );
}
