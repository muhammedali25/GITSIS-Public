import { xmlEscape } from './xlsxStream.js';
import { isTadPair } from './tadCategoryPairs.js';
import { bookmarkHeading } from './tdkIndexXml.js';

const preparationKeys = ['donanim', 'yazilim', 'diger'];

// Reuse the native paragraph and run formatting. These fragments go straight
// to a block producer, so even a title containing {{icerik}} stays literal.
function titled(p, title) {
  let first = true;
  return p.replace(/(<w:t\b[^>]*>)[\s\S]*?<\/w:t>/g, (_, start) => {
    const value = first ? xmlEscape(title) : '';
    first = false;
    return start + value + '</w:t>';
  });
}

// The template has a single numbered Heading2 in each of sections 3 and 4.
// Pair only readable headings by stable identity. Section positions follow
// the order of the cases headings, even if the preparation tree was reordered.
export function tadWordSections(ctx, headings) {
  if (ctx.tdk !== 'tdk21') return;
  // tadNumbering controls ID allocation. Imported documents may contain
  // explicit category pairs even when new test IDs are sequential.
  const { purposeNodes } = ctx.wordCover;
  const groups = new Map();
  const ordered = [];
  let ungrouped = false;
  const invalid = () => {
    const message =
      ctx.lang === 'en'
        ? 'Check the test categories and the placement of their test cases.'
        : 'Test kategorilerini ve test durumlarının yerleşimini kontrol edin.';
    throw Object.assign(new Error(message), { code: 'TDK_SOURCE', status: 422 });
  };

  function bind(block, parent, bound) {
    const tag = block.attributes?.tadCategory;
    if (!tag) {
      // Additional preparation headings have no fixed purposeNodes binding.
      if (parent?.role === 'prep' && !bound) {
        const key = preparationKeys[parent.children.length] || 'donanim';
        const parts = [titled(headings.get(key), block.title)];
        parent.children.push(parts);
        return { key: 'ortak', parts };
      }
      return bound;
    }
    const { number, role } = tag;
    if (!Number.isSafeInteger(number) || !['cases', 'prep'].includes(role)) invalid();
    if (!groups.has(number)) groups.set(number, {});
    const group = groups.get(number);
    if (group[role]) invalid();
    const target = {
      key: role === 'cases' ? 'durumlar' : 'ortak',
      role,
      tag,
      nodeId: block.nodeId,
      title: block.title,
      parts: [],
    };
    group[role] = target;
    if (role === 'cases') {
      target.position = ordered.push(group);
      target.count = 0;
    } else target.children = [];
    return target;
  }

  function caseNumber(parent) {
    if (parent?.role !== 'cases') {
      ungrouped = true;
      return;
    }
    return '4.' + parent.position + '.' + ++parent.count;
  }

  function layout(content) {
    if (!groups.size) return;
    if (ungrouped || ordered.length !== groups.size || ordered.some((g) => !isTadPair(g.cases.tag, g.prep?.tag)))
      invalid();
    const original = ordered.find((group) => group.prep.nodeId === purposeNodes?.ortak) || ordered[0];
    const label = (group, role) =>
      role === 'prep' ? group.prep.title : '[' + group.cases.tag.code + '] ' + group.cases.title;
    const toc = (p) => {
      const section = /w:anchor="tdk21_([34])_1"/.exec(p)?.[1];
      if (!section) return;
      const role = section === '3' ? 'prep' : 'cases';
      return ordered.map((group, i) => {
        const anchor = 'tdk21_' + section + '_';
        const title = xmlEscape(label(group, role));
        const number = section + '.' + (i + 1) + '.';
        return p
          .replaceAll(anchor + '1', anchor + (i + 1))
          .replace(
            /<w:t>[^<]+<\/w:t><w:tab\/><w:t>[^<]*<\/w:t>/,
            () => '<w:t>' + number + '</w:t><w:tab/><w:t>' + title + '</w:t>',
          );
      });
    };
    const body = (key, p) => {
      if (preparationKeys.includes(key)) return [];
      if (key !== 'ortak' && key !== 'durumlar') return;
      const prep = key === 'ortak';
      const role = prep ? 'prep' : 'cases';
      const parts = [];
      for (const [i, group] of ordered.entries()) {
        const anchor = 'tdk21_' + (prep ? 3 : 4) + '_' + (i + 1);
        const id = (ctx.fmt?.bookmarkBase ?? 1) + 2 * i + (prep ? 0 : 1);
        const originalAnchor = prep ? 'tdk21_3_1' : 'tdk21_4_1';
        parts.push(bookmarkHeading(titled(p, label(group, role)), id, anchor, originalAnchor));
        for (const part of group[role].parts) parts.push(part);
        // Keep the three original preparation bindings with their category,
        // including content written before the first category was created.
        if (group === original) for (const part of content.get(key) || []) parts.push(part);
        if (!prep) continue;
        if (group === original) {
          for (const child of preparationKeys) {
            if (!purposeNodes?.[child] && group.prep.children.length) continue;
            parts.push(headings.get(child));
            for (const part of content.get(child) || []) parts.push(part);
          }
        }
        for (const child of group.prep.children) {
          for (const part of child) parts.push(part);
        }
      }
      return parts;
    };
    return { toc, body };
  }
  return { bind, caseNumber, layout };
}
