// Only editable XLSX requirement tables use these roles. A clause number or
// an explicitly mapped attribute is never a request to allocate a text_id.
export const workbookRoles = [
  'sourceId',
  'title',
  'parentHeading',
  'parentHeadingId',
  'childHeading',
  'childHeadingId',
];

const headers = {
  sourceId:
    /^(?:(?:(?:gereksinim|ister|requirement|req|sgd|source|kaynak) )?(?:id|kimlik|kimligi|kodu|code)|sgd (?:no|numarasi|number))$/,
  title: /^(?:(?:gereksinim|ister|requirement|req) )?(?:baslik|basligi|title)$/,
  parentHeading: /^(?:ust baslik|ana baslik|parent heading|main heading|upper heading)$/,
  parentHeadingId:
    /^(?:(?:ust|ana) (?:baslik )?(?:kimlik|kimligi|id|kodu)|(?:parent|main|upper) heading id|parent id)$/,
  childHeading: /^(?:alt baslik|subheading|sub heading|child heading|lower heading)$/,
  childHeadingId:
    /^(?:alt (?:baslik )?(?:kimlik|kimligi|id|kodu)|(?:subheading|sub heading|child heading|lower heading|child) id)$/,
  external: /^(?:harici no|harici kimlik|external id|external number)$/,
};

export function workbookColumns(heads) {
  const cols = {};
  for (const role of Object.keys(headers)) {
    const matches = heads.flatMap((h, i) => (headers[role].test(h) ? [i] : []));
    if (matches.length === 1) cols[role] = matches[0];
  }
  // Do not interpret a parent requirement reference as an outline heading.
  if (cols.parentHeading == null) delete cols.parentHeadingId;
  if (cols.childHeading == null) delete cols.childHeadingId;
  if (cols.sourceId == null && cols.external == null && cols.parentHeading == null && cols.childHeading == null)
    delete cols.title;
  return cols;
}

// Collapse repeated adjacent paths, comparing IDs as well as captions. Work
// within one table and use fixed levels, so the next group is a sibling.
export function workbookOutline(cols, base, emit, range) {
  const fields = ['section', 'parentHeading', 'childHeading'].filter((key) => cols[key] >= 0 || cols[key + 'Id'] >= 0);
  if (!fields.length) return null;
  const path = [];
  return (row) => {
    for (const [depth, field] of fields.entries()) {
      const index = cols[field];
      const text = row.cells[index];
      const idIndex = cols[field + 'Id'];
      const clauseNo = row.cells[idIndex] || '';
      if (!text && !clauseNo) continue;
      const previous = path[depth];
      if (previous && previous.text === text && previous.clauseNo === clauseNo) continue;
      path.length = depth;
      path.push({ text, clauseNo });
      emit({
        text: text || clauseNo,
        clauseNo,
        level: base + depth,
        rule: 'table-section',
        ...range(row, text ? index : idIndex),
      });
    }
  };
}
