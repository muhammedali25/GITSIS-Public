import { bytesDigest } from './docxSafePackage.js';
import { fieldDigest } from './docxRichFields.js';

const digest = (value) => bytesDigest(Buffer.from(JSON.stringify(value)));
const normalized = (value) =>
  String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .trim();

export function compareRevision(base, current, incoming) {
  if (normalized(current) === normalized(incoming)) return 'same';
  if (normalized(base) === normalized(incoming)) return 'local';
  return normalized(base) === normalized(current) ? 'incoming' : 'conflict';
}

// Mark both sides of an inversion. Removing a block or inserting a paragraph
// must not flag the remainder of the document as moved.
export function unorderedFields(expected, actual) {
  const index = new Map(expected.map((key, i) => [key, i]));
  const moved = new Set();
  let high = -1;
  let low = expected.length;
  for (let i = 0; i < actual.length; i++) {
    const left = actual[i];
    const right = actual[actual.length - 1 - i];
    if (index.has(left)) {
      if (index.get(left) < high) moved.add(left);
      high = Math.max(high, index.get(left));
    }
    if (index.has(right)) {
      if (index.get(right) > low) moved.add(right);
      low = Math.min(low, index.get(right));
    }
  }
  return moved;
}

// Additional optional v1 evidence. Ignore how Word splits adjacent runs.
// Store hashes only, including for table cells. Never return tokens or hashes.
export function fieldReview(blocks) {
  const cells = {};
  let table = 0;
  let count = 0;
  const project = (list, styled) =>
    list.map((block) => {
      if (block.kind === 'table') {
        const number = styled ? null : ++table;
        return [
          styled ? block.widths : null,
          block.rows.map((row, i) =>
            row.cells.map((cell) => {
              const children = project(cell.blocks, styled);
              if (!styled && ++count <= 500)
                cells[`${number}/${i + 1}/${cell.col + 1}`] = digest([cell.span, cell.rowSpan, cell.header, children]);
              return children;
            }),
          ),
        ];
      }
      const runs = [];
      for (const run of block.runs) {
        if (run.kind !== 'text') {
          runs.push([null, run.token]);
          continue;
        }
        const style = styled ? run.tags.join(' ') : '';
        if (runs.at(-1)?.[0] === style) runs.at(-1)[1] += run.value;
        else runs.push([style, run.value]);
      }
      return runs;
    });
  return {
    text: digest(project(blocks, false)),
    style: digest(project(blocks, true)),
    structure: fieldDigest(blocks),
    cells,
    limited: count > 500,
  };
}

export function reviewDelta(before, blocks) {
  if (!before) return {};
  const after = fieldReview(blocks);
  const same = before.text === after.text && before.structure === after.structure;
  const keys = new Set([...Object.keys(before.cells), ...Object.keys(after.cells)]);
  const cells = [];
  let limited = before.limited || after.limited;
  for (const key of keys) {
    if (before.cells[key] === after.cells[key]) continue;
    if (cells.length >= 25) {
      limited = true;
      break;
    }
    const [table, row, column] = key.split('/').map(Number);
    cells.push({ table, row, column });
  }
  return {
    textChanged: before.text !== after.text,
    formatOnly: same && before.style !== after.style,
    ...(cells.length ? { cells } : {}),
    ...(limited ? { cellLimit: true } : {}),
  };
}
