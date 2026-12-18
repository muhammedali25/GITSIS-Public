import { analyzeQualityCandidates } from './qualityCandidates.js';
import { parseRichText, plainTextOf } from './richText.js';

function removeReferenceLabels(blocks) {
  const blankReferences = (runs) => {
    for (const run of runs ?? []) {
      if (run.link?.kind === 'item' || run.link?.kind === 'doc') run.text = ' ';
    }
  };
  for (const block of blocks) {
    if (block.kind === 'table') {
      blankReferences(block.table.caption);
      for (const row of block.table.rows) {
        for (const cell of row.cells) removeReferenceLabels(cell.blocks);
      }
    } else {
      blankReferences(block.runs);
    }
  }
}

export function runCandidateAnalysis({ items, edges, glossary, graphComplete, partialReasons }) {
  const inputs = items.map(({ html, complete, ...item }) => {
    if (!complete) return { ...item, text: '', complete: false };
    // Reference labels are metadata. Analyze only the authored wording around them.
    const parsed = parseRichText(html);
    removeReferenceLabels(parsed.blocks);
    return { ...item, text: plainTextOf(parsed), complete: !parsed.truncated };
  });
  const result = analyzeQualityCandidates({
    items: inputs,
    glossary,
    graphComplete,
    links: edges.map(({ parentId, childId, clearanceLevel }) => ({
      parent: { entityType: 'requirement', id: parentId },
      child: { entityType: 'requirement', id: childId },
      clearanceLevel,
    })),
  });
  return { ...result, partialReasons: [...new Set([...result.partialReasons, ...partialReasons])].sort() };
}
