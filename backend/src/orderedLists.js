const formats = new Map([
  ['A', 'upperLetter'],
  ['a', 'lowerLetter'],
  ['I', 'upperRoman'],
  ['i', 'lowerRoman'],
]);

export function orderedLabel({ n, type }) {
  if (!formats.has(type)) return String(n) + '.';
  let value = '';
  if (type === 'i' || type === 'I') {
    if (n > 3999) return String(n) + '.';
    for (const [amount, roman] of [
      [1000, 'M'],
      [900, 'CM'],
      [500, 'D'],
      [400, 'CD'],
      [100, 'C'],
      [90, 'XC'],
      [50, 'L'],
      [40, 'XL'],
      [10, 'X'],
      [9, 'IX'],
      [5, 'V'],
      [4, 'IV'],
      [1, 'I'],
    ]) {
      while (n >= amount) {
        value += roman;
        n -= amount;
      }
    }
  } else
    while (n > 0) {
      value = String.fromCharCode(65 + ((n - 1) % 26)) + value;
      n = Math.floor((n - 1) / 26);
    }
  return (type === type.toLowerCase() ? value.toLowerCase() : value) + '.';
}

// One abstract definition per format/depth, a new instance for every restart.
// Never reuse a template or bullet ID, including the writer's virtual ID 2.
export function orderedLists(fmt) {
  const abstracts = new Map(),
    instances = [],
    levels = [];
  return {
    id(list) {
      const depth = Math.min(8, list.level - 1);
      const format = formats.get(list.type) || 'decimal';
      levels.length = depth + 1;
      const current = levels[depth];
      if (current && current.format === format && current.last + 1 === list.n && !list.restart) {
        current.last = list.n;
        return current.id;
      }
      const key = format + '-' + depth;
      if (!abstracts.has(key)) {
        const index = fmt.bulletAbstractId + abstracts.size + 1;
        const left = 360 * (depth + 2);
        const xml = `<w:abstractNum w:abstractNumId="${index}"><w:multiLevelType w:val="multilevel"/><w:lvl w:ilvl="${depth}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="%${depth + 1}."/><w:lvlJc w:val="left"/><w:pPr><w:tabs><w:tab w:val="num" w:pos="${left}"/></w:tabs><w:ind w:left="${left}" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>`;
        abstracts.set(key, { index, xml });
      }
      const id = Math.max(2, fmt.bulletNumId) + instances.length + 1;
      const ref = abstracts.get(key).index;
      instances.push(
        `<w:num w:numId="${id}"><w:abstractNumId w:val="${ref}"/><w:lvlOverride w:ilvl="${depth}"><w:startOverride w:val="${list.n}"/></w:lvlOverride></w:num>`,
      );
      levels[depth] = { format, id, last: list.n };
      return id;
    },
    definitions: () => [...abstracts.values()].map((a) => a.xml).join(''),
    instances: () => instances.join(''),
  };
}
