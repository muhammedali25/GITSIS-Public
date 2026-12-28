import { paragraphText, PURPOSE_SLOT } from './docxTemplate.js';
import { purposeCatalog } from './purposeCatalog.js';
import { hasCommonSections } from './systemInfo.js';
import { tadWordSections } from './tdk21.js';
import { bodyParts, pruneTdkIndex } from './tdkIndexXml.js';

// Only inspect the packaged template, after native form extraction and before
// substitution. In particular, never scan user text for template placeholders.
// Skip the intact reference table in TDK 14B as a unit. Its cells are not
// body paragraphs, even when they use the same Normal style as stock prose.
const styleOf = (p) => /<w:pStyle\b[^>]*\bw:val="([^"]+)"/.exec(p)?.[1];

async function capture(blocks, key) {
  const parts = [];
  await blocks[key]((part) => {
    if (part) parts.push(part);
  });
  blocks[key] = async (write) => {
    for (const part of parts) await write(part);
  };
  return parts;
}

// A caption must not outlive its table. Keep the enclosing TOC field runs
// intact when dropping a cached hyperlink to an omitted table or figure.
async function pruneCaptions(xml, blocks, plan, purposeKey) {
  const omitted = new Set();
  const anchors = new Set();
  let caption;
  for (const [p] of xml.matchAll(bodyParts)) {
    if (p.startsWith('<w:tbl')) {
      caption = null;
      continue;
    }
    if (['Caption', '1249'].includes(styleOf(p))) {
      caption = p;
      continue;
    }
    if (!caption) continue;
    const text = paragraphText(p).trim();
    if (!text) continue;
    const key = /^\{\{(tdk[\w.]+)\}\}$/.exec(text)?.[1];
    if (key && blocks[key]) {
      const parts = await capture(blocks, key);
      if (plan) plan[key] = parts.length > 0;
      const present = key === 'tdk16.yapi' ? parts.length : parts.some((part) => /<w:tbl\b/.test(part));
      if (!present) {
        omitted.add(caption);
        const name = /<w:bookmarkStart\b[^>]*\bw:name="([^"]+)"/.exec(caption)?.[1];
        if (name) anchors.add(name);
      }
    }
    caption = null;
  }
  if (!omitted.size) return xml;
  if (purposeKey === 'tdk19') return pruneTdkIndex(xml, omitted, anchors);
  return xml
    .replace(bodyParts, (p) => (omitted.has(p) ? '' : p))
    .replace(/<w:hyperlink\b[^>]*\bw:anchor="([^"]+)"[^>]*>[\s\S]*?<\/w:hyperlink>/g, (link, name) =>
      anchors.has(name) ? '' : link,
    );
}

// Ek B has two unnumbered appendix pages, each with a separate page break,
// title and index entry. Suppress only pages with no authorized records.
async function planAppendices(xml, blocks, plan) {
  const reverse = await capture(blocks, 'tdk14b.geri');
  const present = { A: reverse.length || plan['tdk14b.ileri'] !== false, B: plan['tdk14b.faaliyet'] !== false };
  if (present.A && present.B) return xml;
  let index = false;
  let page;
  return xml.replace(bodyParts, (p) => {
    if (p.startsWith('<w:tbl')) return p;
    const text = paragraphText(p).trim();
    const item = /^(?:EK|APPENDIX)\s*–\s*([AB])/.exec(text);
    if (item) {
      if (item[0] === text) page = item[1];
      else index = true;
      return present[item[1]] ? p : '';
    }
    if (index && !text && /<w:br\b[^>]*w:type="page"/.test(p)) {
      const next = page ? 'B' : 'A';
      return present[next] ? p : '';
    }
    if (page && !present[page]) return '';
    if (!present.A && /^(?:Bkz\. Ek A,|See Appendix A,)/.test(text)) return '';
    if (/^(?:Test planı Bölüm 2’de,|Section 2 contains the test plan\.)/.test(text)) return '';
    return p;
  });
}

export function purposeBody(ctx, xml) {
  const { purposeKey, purposeNodes, details } = ctx.wordCover;
  if (!purposeKey || purposeKey !== ctx.tdk || !xml) return;
  const sections = purposeCatalog[purposeKey]?.sections;
  const depthOf = (style) => {
    if (!style) return 0;
    const level = ctx.fmt.st.heading.indexOf(style);
    if (level > 0) return level;
    // Retain the original numeric TDK 38 IDs and older built-in templates.
    if (style === '1070' || style === '1071') return Number(style) - 1069;
    return Number(/^Heading([1-9])$/.exec(style)?.[1]);
  };
  // The catalog follows actual body headings, including levels omitted from
  // the cached TOC. Never guess by translated, edited or repeated titles.
  const depths = [];
  const headings = new Map();
  const markers = new Map();
  for (const [p] of xml.matchAll(bodyParts)) {
    if (p.startsWith('<w:tbl')) continue;
    const depth = depthOf(styleOf(p));
    if (depth) {
      headings.set(sections?.[depths.length]?.key, p);
      depths.push(depth);
    }
    const marker = /^\{\{(tdk[\w.]+)\}\}$/.exec(paragraphText(p).trim())?.[1];
    if (marker) markers.set(marker, sections?.[depths.length - 1]?.key);
  }
  if (!sections || depths.length !== sections.length || depths.some((d, i) => d !== sections[i].depth)) {
    const message =
      ctx.lang === 'en'
        ? 'The Word template headings do not match the selected document purpose.'
        : 'Word şablonundaki başlıklar seçilen doküman amacıyla uyuşmuyor.';
    throw Object.assign(new Error(message), { code: 'TDK_SOURCE', status: 422 });
  }
  const byNode = new Map();
  const content = new Map();
  const common = hasCommonSections(ctx.wordCover);
  const textSections = new Set();
  const tad = tadWordSections(ctx, headings);
  for (const s of sections) {
    const id = purposeNodes?.[s.key];
    if (id == null) continue;
    if (typeof id !== 'string' || !id.trim() || byNode.has(id)) {
      const message =
        ctx.lang === 'en'
          ? 'Check the document heading mappings for the selected template.'
          : 'Seçilen şablonun doküman başlık eşlemelerini kontrol edin.';
      throw Object.assign(new Error(message), { code: 'TDK_SOURCE', status: 422 });
    }
    byNode.set(id, s);
  }
  const stack = [];
  const hasFieldBody = (field) => sections.some((s) => s.field === field && content.has(s.key));

  // forEachBlock emits only readable entries, in DFS order, with zero-based
  // depth. Render immediately while the chunk's rich references are available.
  async function emit(block, render, section, fallback) {
    stack.length = block.depth ?? 0;
    if (block.kind === 'heading') {
      const bound = byNode.get(block.nodeId);
      const target = tad ? tad.bind(block, stack.at(-1)?.target, bound) : bound;
      stack.push({ title: block.title, clauseNo: block.clauseNo, target });
      return;
    }
    const index = stack.findLastIndex((h) => h?.target);
    const target = stack[index]?.target;
    if (common && block.kind === 'text' && ['kimlik', 'sistem', 'ozet'].includes(target?.key)) {
      textSections.add(target.key);
      // An empty text node also suppresses the automatic system description.
      if (!content.has(target.key)) content.set(target.key, []);
    }
    const path = stack
      .map((h) => h?.title)
      .filter(Boolean)
      .join(' / ');
    const write = (part) => {
      if (!target) return fallback(part);
      if (target.parts) {
        target.parts.push(part);
        return;
      }
      if (!content.has(target.key)) content.set(target.key, []);
      content.get(target.key).push(part);
    };
    const append = async (part) => {
      if (!part) return;
      // Suppress generated headings only. Keep user subheadings once, with
      // their first non-empty descendant, and never add a synthetic dash.
      for (let i = index + 1; i < stack.length; i++) {
        const h = stack[i];
        if (!h?.title || h.written) continue;
        // An unbound child keeps its relative outline level even if its
        // parent moved to a deeper or shallower section in the Word template.
        const level = target?.depth ? target.depth + i - index - 1 : i + (purposeKey === 'tdk15' ? 2 : 0);
        await write(section(h.title, Math.min(8, level), h.clauseNo));
        h.written = true;
      }
      await write(part);
    };
    const caseNumber = block.kind === 'testItem' ? tad?.caseNumber(stack.at(-1)?.target) : undefined;
    await render(block, append, path, target?.key, caseNumber);
  }

  async function mount(blocks, appendixXml, automaticAbbreviations) {
    // A section can precede icerik. Populate the existing indexes once before
    // any producer runs, leaving unbound root content, totals and retired IDs
    // in the original (mandatory, unique) icerik slot.
    await capture(blocks, 'icerik');
    // Fill only a mapped, ordinary abbreviations section. Explicit slots,
    // native form fields and hand-authored cover text retain their own layout.
    if (
      automaticAbbreviations &&
      purposeNodes?.kisaltmalar &&
      sections.some((s) => s.key === 'kisaltmalar' && !s.field) &&
      !details?.kisaltmalar?.trim() &&
      !details?.abbreviations?.trim() &&
      ![...markers.values()].includes('kisaltmalar') &&
      !/\{\{(?:kisaltmalar|abbreviations)\}\}/i.test(xml)
    ) {
      const table = await automaticAbbreviations();
      if (table) content.set('kisaltmalar', [table, ...(content.get('kisaltmalar') ?? [])]);
    }
    const layout = tad?.layout(content);
    const plan = purposeKey === 'tdk14b' ? {} : null;
    let template = await pruneCaptions(xml, blocks, plan, purposeKey);
    if (plan) template = await planAppendices(template, blocks, plan);
    const slots = [];
    let heading = -1;
    let filled = false;
    let next = 0;
    blocks.purpose = async (write) => {
      for (const part of slots[next++]) await write(part);
    };
    const insert = (parts) => {
      if (!parts.length) return '';
      slots.push(parts);
      return PURPOSE_SLOT;
    };
    return template.replace(bodyParts, (p) => {
      if (p.startsWith('<w:tbl')) return p;
      const style = styleOf(p);
      if (layout && style === 'TOC2') {
        const entries = layout.toc(p);
        if (entries) return insert(entries);
      }
      if (depthOf(style)) {
        const s = sections[++heading];
        const parts = content.get(s.key);
        if (s.key === 'ekler' && appendixXml) {
          const table = appendixXml();
          if (table) {
            filled = true;
            return p + insert([table, ...(parts ?? [])]);
          }
        }
        filled = Boolean(parts || (s.field && details?.[s.field]?.trim()));
        const category = layout?.body(s.key, p);
        if (category) return insert(category);
        return parts ? p + insert(parts) : p;
      }
      if (heading < 0 || !['Normal', 'TDKBody'].includes(style)) return p;
      const text = paragraphText(p).trim();
      if (text === '—') return '';
      const key = sections[heading].key;
      if (
        purposeKey === 'tdk21' &&
        key === 'kisaltmalar' &&
        content.get(key)?.length &&
        /^TAD\s+(?:Test Açıklama Dokümanı|Test Description)$/.test(text)
      )
        return '';
      // The editable 1.1–1.3 paragraphs replace stock prose. Leave actual
      // detail producers, classification banners and the unique icerik slot.
      if (textSections.has(key)) {
        if (key === 'kimlik' && text.includes('{{proje.ad}}')) return '';
        if (key === 'ozet' && (!text.includes('{{') || text.includes('{{belge.baslik}}'))) return '';
      }
      // Only replace fallback directions, never the template's explanatory
      // notes (e.g. TDK 14B verification method definitions).
      if (
        filled &&
        (text === '{{tdk.aciklama}}' ||
          /^(?:Bkz\. |See (?:[Ss]ection|Appendix) |Kayıtlı test ortamları bölüm |Recorded test environments appear in section |Test adımları ve beklenen sonuçlar bölüm )/.test(
            text,
          ))
      )
        return '';
      return p;
    });
  }

  return { emit, mount, hasFieldBody, markers };
}
