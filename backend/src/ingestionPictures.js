import { bad } from './chainCommon.js';
import { candidateRichPlan } from './docxIngestionRich.js';
import { effective } from './ingestionTransfer.js';

const invalid = () =>
  bad('Görsel seçimi güncel değil. Görselleri ve hedef maddeleri tekrar inceleyin.', 409, 'INVALID_IMAGE_SELECTION');

// Edits are specific to a placement, never to a shared file digest. Keep transferred
// pictures out of the input walk so moving A → B and B → A is deterministic.
export function planPictures(edits, candidates, mode, material) {
  if (!Array.isArray(edits) || !edits.length || edits.length > 500 || !material) throw invalid();
  const byId = new Map(
    candidates.filter((c) => !['heading', 'reject'].includes(effective(c, mode))).map((c) => [c.id, c]),
  );
  const rules = new Map();
  const overrides = new Map();
  const empty = new Set();
  const destinations = new Set();
  let excluded = 0,
    moved = 0,
    emptyTables = 0;
  const hasContent = (blocks) =>
    blocks.some((block) =>
      block.kind === 'paragraph'
        ? block.runs.some((run) => run.kind !== 'text' || run.value?.trim())
        : block.rows.some((row) => row.cells.some((cell) => hasContent(cell.blocks))),
    );
  for (const edit of edits) {
    const source = byId.get(edit?.id);
    if (
      source?.rich?.state !== 'ready' ||
      !Number.isInteger(edit.index) ||
      edit.index < 0 ||
      edit.index >= source.rich.images
    )
      throw invalid();
    if (edit.width != null && (!Number.isInteger(edit.width) || edit.width < 16 || edit.width > 4096)) throw invalid();
    if (edit.alt != null && (typeof edit.alt !== 'string' || edit.alt.length > 300 || /[\p{Cc}]/u.test(edit.alt)))
      throw invalid();
    if (edit.exclude !== undefined && typeof edit.exclude !== 'boolean') throw invalid();
    if (
      edit.to != null &&
      (edit.exclude ||
        !byId.has(edit.to) ||
        edit.to === source.id ||
        ['partial', 'invalidated'].includes(byId.get(edit.to).rich?.state))
    )
      throw invalid();
    if (!rules.has(source.id)) rules.set(source.id, new Map());
    if (rules.get(source.id).has(edit.index)) throw invalid();
    rules.get(source.id).set(edit.index, edit);
    if (edit.to) destinations.add(edit.to);
  }
  const entry = (id) => {
    if (!overrides.has(id)) overrides.set(id, { append: [], delta: 0 });
    return overrides.get(id);
  };
  for (const [id, changes] of rules) {
    const c = byId.get(id);
    const blocks = candidateRichPlan(c, material.units);
    if (!blocks) throw invalid();
    let index = 0;
    const walk = (items) =>
      items.map((block) => {
        if (block.kind !== 'paragraph')
          return {
            ...block,
            rows: block.rows.map((row) => ({
              ...row,
              cells: row.cells.map((cell) => ({ ...cell, blocks: walk(cell.blocks) })),
            })),
          };
        const runs = [];
        for (const original of block.runs) {
          if (original.kind !== 'image') {
            runs.push(original);
            continue;
          }
          const edit = changes.get(index++);
          if (!edit) {
            runs.push(original);
            continue;
          }
          if (edit.exclude) {
            excluded++;
            entry(id).delta--;
            continue;
          }
          const run = { ...original };
          if (edit.width != null) {
            const asset = material.images.get(run.digest);
            const width = run.width || asset?.w;
            const height = run.height || asset?.h;
            if (!(width > 0 && height > 0)) throw invalid();
            run.width = edit.width;
            run.height = Math.max(1, Math.round((edit.width * height) / width));
            if (run.height > 4096) throw invalid();
          }
          if (edit.alt != null) run.alt = edit.alt.trim();
          if (!edit.to) runs.push(run);
          else {
            entry(edit.to).append.push({ kind: 'paragraph', runs: [run] });
            entry(edit.to).delta++;
            entry(id).delta--;
            moved++;
          }
        }
        return { ...block, runs };
      });
    entry(id).blocks = walk(blocks);
    if (index !== c.rich.images) throw invalid();
    if (!hasContent(entry(id).blocks)) {
      if (destinations.has(id)) {
        entry(id).blocks = [];
        entry(id).removedTables = c.rich.tables || 0;
        emptyTables += entry(id).removedTables;
        continue;
      }
      if (effective(c, mode) === 'requirement') throw invalid();
      emptyTables += c.rich.tables || 0;
      empty.add(id);
    }
  }
  if (empty.size === byId.size) throw invalid();
  return { overrides, empty, moved, excluded, emptyTables };
}
