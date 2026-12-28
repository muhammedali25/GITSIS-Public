// Only the cases heading owns the identifier. Older preparations repeated it.
// An explicit legacy value must agree, even when the category numbers match.
export function isTadPair(cases, prep) {
  return (
    cases?.role === 'cases' &&
    prep?.role === 'prep' &&
    Number.isSafeInteger(cases.number) &&
    cases.number === prep.number &&
    typeof cases.code === 'string' &&
    Boolean(cases.code.trim()) &&
    (prep.code === undefined || prep.code === cases.code)
  );
}

// Never choose between duplicate headings, or pair by a mutable title or position.
export function tadCategoryPairs(headings) {
  const pairs = new Map();
  for (const node of headings) {
    const tag = node.attributes?.tadCategory;
    if (node.kind !== 'heading' || !tag) continue;
    if (!pairs.has(tag.number)) pairs.set(tag.number, {});
    const pair = pairs.get(tag.number);
    if (!['cases', 'prep'].includes(tag.role) || pair[tag.role]) return null;
    pair[tag.role] = node;
  }
  for (const { cases, prep } of pairs.values()) {
    if (!isTadPair(cases?.attributes.tadCategory, prep?.attributes.tadCategory)) return null;
  }
  return pairs;
}
