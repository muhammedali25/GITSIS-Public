// Call only after the same whole-document clearance and type checks as the cover.
// Do not copy text, people, identifiers or role assignments into the counts.
export async function savedCoverCounts(db, doc, items) {
  const groups = await db.documentNode.groupBy({
    by: ['kind'],
    where: { projectId: doc.projectId, documentId: doc.id, kind: { in: ['heading', 'text', 'clause'] } },
    _count: { _all: true },
  });
  const result = {
    heading: 0,
    text: 0,
    clause: 0,
    requirement: 0,
    testcase: 0,
    approval: { Approved: 0, Pending: 0, Rejected: 0, unknown: 0 },
  };
  for (const { kind, _count } of groups) result[kind] = _count._all;
  const seen = new Set();
  for (const row of items) {
    const { entityType, id, approvalStatus } = row;
    if (!id || !['requirement', 'testcase'].includes(entityType)) continue;
    const key = entityType + '/' + id;
    if (seen.has(key)) continue;
    seen.add(key);
    result[entityType]++;
    result.approval[Object.hasOwn(result.approval, approvalStatus) ? approvalStatus : 'unknown']++;
  }
  return result;
}

// The stored version belongs to the document. A client cannot attach a note
// to a different issue or supply an approval, a signature or a date.
export function summaryForVersion(cover, versionLabel) {
  const note = cover?.revisionNote;
  return versionLabel && note?.versionLabel === versionLabel && typeof note.text === 'string' ? note.text : '';
}

export function updateSummary(cover, value, versionLabel) {
  if (
    typeof value !== 'string' ||
    value.length > 1000 ||
    /[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(value.replace(/[\t\n\r]/g, '')) ||
    (value.trim() && !versionLabel)
  ) {
    throw Object.assign(new Error('Değişiklik özetini kontrol edin.'), { status: 400, code: 'WORD_COVER_INVALID' });
  }
  const text = value.trim().replace(/\r\n?/g, '\n');
  if (text) cover.revisionNote = { versionLabel, text };
  else delete cover.revisionNote;
}

// A draft note is explicitly marked, with no author, date or approval. During
// publication only the already verified row of that exact issue may use it.
export function coverHistoryRows(ctx, rows, releasedIds) {
  const publication = ctx.wordPublication;
  const cover = publication ? publication.cover : ctx.wordCover;
  const note = summaryForVersion(cover, ctx.wordVersion);
  if (!note || ctx.preview || !ctx.tdk || cover.format !== ctx.tdk) return rows;
  if (publication) {
    if (!publication.baselineId || publication.flow?.versionLabel !== ctx.wordVersion) return rows;
    const i = releasedIds.indexOf(publication.baselineId);
    if (i < 0 || rows[i]?.version !== ctx.wordVersion) return rows;
    return rows.map((row, index) => (index === i ? { ...row, description: note } : row));
  }
  if (
    ctx.source?.snapshot ||
    ctx.docRow?.status !== 'draft' ||
    ctx.docRow.approvalCompletedAt ||
    ctx.docRow.versionState === 'baselined' ||
    rows.some((r) => r.version === ctx.wordVersion)
  )
    return rows;
  return [
    ...rows,
    {
      version: ctx.wordVersion,
      date: '',
      name: '',
      section: '',
      type: cover.language === 'en' ? 'Draft' : 'Taslak',
      description: note,
    },
  ];
}
