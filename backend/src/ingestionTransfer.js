// Only aggregate counts leave the parser. A placement is not a file: repeated uses
// of one digest are counted separately. Word table rows can be separate blocks.
export function sourceInventory(hints, candidates) {
  const rich = hints.rich;
  if (!rich && !hints.pdf) return null;
  if (!rich) return { pdf: hints.pdf };
  const verified = rich.inventory
    ? rich.inventory.images - rich.inventory.unsupportedImages
    : (rich.units?.reduce((n, u) => n + (u.images || 0), 0) ?? 0);
  const mapped = candidates.reduce((n, c) => n + (c.rich?.images || 0), 0);
  return {
    images: rich.inventory?.images ?? verified,
    tables: rich.inventory?.tables ?? null,
    ...(rich.inventory?.orientation === 'landscape' && { orientation: 'landscape' }),
    unsupportedImages: rich.inventory?.unsupportedImages ?? 0,
    unsupportedDrawings: rich.inventory?.unsupportedDrawings ?? 0,
    issues: rich.issues?.slice(0, 100) ?? [],
    unplacedImages: Math.max(0, verified - mapped),
    warnings: [...new Set(rich.warnings || [])],
  };
}

export function effective(c, mode) {
  if (c.decision) return c.decision;
  if (mode === 'suggested') return c.classification;
  if (c.classification === 'heading') return 'heading';
  return mode === 'skip' ? 'reject' : 'clause';
}

export const UNDECIDED_MODES = ['clause', 'suggested', 'skip'];

export function transferPlan(candidates, mode, source) {
  const plan = {
    images: 0,
    tables: 0,
    skipped: 0,
    excludedImages: 0,
    excludedTables: 0,
    partial: 0,
    invalidated: 0,
    headingLoss: 0,
    requiresReview: false,
  };
  for (const c of candidates) {
    const decision = effective(c, mode);
    const rich = c.rich;
    if (decision === 'reject') {
      plan.skipped++;
      plan.excludedImages += rich?.images || 0;
      plan.excludedTables += rich?.tables || 0;
    } else if (rich?.state === 'invalidated') plan.invalidated++;
    else if (rich?.state === 'partial') plan.partial++;
    else if (rich?.state === 'ready') {
      if (decision === 'heading') {
        if (rich.images || rich.tables) plan.headingLoss++;
      } else {
        plan.images += rich.images || 0;
        plan.tables += rich.tables || 0;
      }
    }
  }
  plan.requiresReview = Boolean(
    plan.partial ||
    plan.invalidated ||
    plan.headingLoss ||
    source?.unsupportedImages ||
    source?.unsupportedDrawings ||
    source?.unplacedImages ||
    source?.pdf?.emptyPages ||
    source?.pdf?.unverified ||
    source?.pdf?.unscoredPages?.length ||
    source?.pdf?.retainedLayerPages?.length ||
    source?.pdf?.lowConfidencePages?.length ||
    source?.warnings?.some(
      (key) =>
        ![
          'DOCX_FORMAT_PARTIAL',
          'DOCX_NUMBERING_PARTIAL',
          'DOCX_LINK_FLATTENED',
          'DOCX_IMAGE_LAYOUT',
          'DOCX_RICH_PARTIAL',
        ].includes(key),
    ),
  );
  return plan;
}

// The UI shows the server's projection, and commit recomputes it under the same
// project lock used for writes. No HTML, bytes, paths or CMS proof in summaries.
export function transferSummary(candidates, source) {
  if (!source) return {};
  const modes = Object.fromEntries(UNDECIDED_MODES.map((mode) => [mode, transferPlan(candidates, mode, source)]));
  return { transfer: { source, modes } };
}
