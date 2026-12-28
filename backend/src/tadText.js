import { cleanRichText } from './sanitize.js';
import { decodeEntities } from './richText.js';
import { prepareRichText } from './richRefs.js';
import { userPermissions } from './permissions.js';
import { TAD_RICH, tadHtml, tadRichFields } from './tadRich.js';

// Called only with a validated, fresh write object. Reuse the same reference
// resolution and classification checks as the normal description editor.
export async function prepareTadText(db, req, pid, data, clearanceLevel, previous) {
  let perms;
  // Steps move when one is inserted above them. Content this test already holds
  // was accepted before, so its position does not decide what counts as new.
  const steps = Array.isArray(previous?.steps) ? previous.steps : [];
  const kept = new Set(steps.flatMap((s) => [s?.action, s?.expected]).filter((v) => tadHtml(v) !== null));
  const keptHtml = [...kept].map(tadHtml).join('');
  for (const { owner, key, html, old, limit } of tadRichFields(data, previous)) {
    const step = key === 'action' || key === 'expected';
    if (owner[key] === old || (step && kept.has(owner[key]))) continue;
    const cleaned = cleanRichText(html);
    if (cleaned.includes('data-')) perms ??= await userPermissions(db, req);
    const prepared = await prepareRichText(db, pid, cleaned, {
      previousHtml: step ? keptHtml : tadHtml(old) || '',
      perms,
      clearanceLevel,
    });
    const content = /<img\b/i.test(prepared) || decodeEntities(prepared.replace(/<[^>]*>/g, '')).trim();
    if (!content && step)
      throw Object.assign(new Error('Test adımı ve beklenen sonuç boş bırakılamaz.'), {
        status: 400,
        code: 'INVALID_FIELD',
      });
    const stored = content || /<(?:table|hr)\b/i.test(prepared) ? TAD_RICH + prepared : '';
    if (stored.length > limit)
      throw Object.assign(new Error(`Biçimlendirme dahil en fazla ${limit} karakter girilebilir.`), {
        status: 413,
        code: 'RICH_TEXT_TOO_LARGE',
      });
    owner[key] = stored;
  }
}
