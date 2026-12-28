import { actorOf, audit, bad } from './chainCommon.js';
import { cleanRichText } from './sanitize.js';

// Both entry points hold the same project lock. Trashed terms do not reserve a name.
export async function assertGlossaryTermFree(db, pid, term, exceptId = null) {
  const dup = await db.glossaryTerm.findFirst({
    where: {
      projectId: pid,
      deletedAt: null,
      term: { equals: term, mode: 'insensitive' },
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    select: { id: true, text_id: true, term: true },
  });
  if (dup) throw bad(`Bu terim sözlükte zaten var: "${dup.term}" (${dup.text_id}).`, 409, 'GLOSSARY_TERM_EXISTS');
}

export async function createGlossaryTermTx(tx, req, pid, { text_id, term, definition, author }) {
  await assertGlossaryTermFree(tx, pid, term);
  const created = await tx.glossaryTerm.create({
    data: { projectId: pid, text_id, term, definition: cleanRichText(definition), author },
  });
  await audit(tx, pid, {
    action: 'CREATE',
    entityType: 'glossary',
    entityId: created.id,
    textId: created.text_id,
    actor: actorOf(req),
    message: `Sözlük terimi eklendi: "${created.term}".`,
  });
  return created;
}
