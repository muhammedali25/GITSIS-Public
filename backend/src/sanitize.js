// ============================================================================
//  sanitize.js — Zengin metin (aciklama / dugum govdesi) icin KATI BEYAZ LISTE.
//
//  Asama 6 (IP-6.1) modeli: sozlesme 14 bolum 2. Izinli olan her sey burada
//  acikca sayilir; listede olmayan etiket/oznitelik/stil atilir:
//    - paragraf, satir sonu, aciklama ici basliklar (h3-h6; h1/h2 -> h3),
//    - kalin / italik / alti cizili / ustu cizili / alt simge / ust simge / kod,
//    - sirali / sirasiz ic ice listeler, alinti blogu, yatay cizgi,
//    - TABLO (caption, colgroup/col, thead/tbody/tfoot, tr, th/td; colspan /
//      rowspan 1..100; hucre hizasi ve sutun genisligi yalniz stil olarak),
//    - BAGLANTI uc tur: ic oge atfi <a data-item-id>, ic belge / bolum atfi
//      <a data-doc-id [data-node-id]>, dis adres <a href> (sema beyaz listesi
//      http/https/mailto + yapilandirmayla file: ve UNC). Ic atifta href tutulmaz;
//      dis adrese rel="noopener noreferrer" yazilir, target asla.
//    - GORSEL: belge kutuphanesinden <img data-file-id> (src tutulmaz; sunucu
//      dogrulamali rotadan verilir) ya da geriye uyum icin kucuk gomulu raster
//      data: URI (png/jpeg/gif/webp; SVG asla).
//  Eski (onceki surum) bicimlendirme — font, renk, yazi boyutu — korunur; eski
//  kayitlar aynen gecerlidir (tests/phase16-sanitize.test.js uyum kaniti).
//
//  Ozellikler: olay oznitelikleri, javascript:/data: baglantilari, CSS url(),
//  bilinmeyen stil ve etiketler atilir; ic ice derinlik ve boyut sinirli;
//  IDEMPOTENT: cleanRichText(cleanRichText(x)) === cleanRichText(x).
// ============================================================================
import sanitizeHtml from 'sanitize-html';
import { isUtf8 } from 'node:buffer';
import { matchesPngShape, validDocxFill, validDocxGrid } from './richText.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Yapilandirilabilir sinirlar (ortam degiskeni cagri aninda okunur). */
export function richTextLimits(env = process.env) {
  const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
  return {
    maxChars: num(env.RICH_TEXT_MAX_CHARS, 4_000_000),
    maxInlineImageBytes: num(env.RICH_TEXT_INLINE_IMAGE_MAX_BYTES, 5 * 1024 * 1024),
    maxCells: num(env.RICH_TEXT_MAX_TABLE_CELLS, 20_000),
    nestingLimit: num(env.RICH_TEXT_NESTING_LIMIT, 40),
  };
}

/** Dis baglanti semalari (http, https, mailto varsayilan; file: ve UNC yapilandirmayla). */
export function linkSchemes(env = process.env) {
  const raw = String(env.RICH_TEXT_LINK_SCHEMES || 'http,https,mailto')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s) => /^[a-z][a-z0-9+.-]{0,20}$/.test(s) && s !== 'javascript' && s !== 'data' && s !== 'vbscript');
  return { schemes: raw, unc: env.RICH_TEXT_ALLOW_UNC === '1' || env.RICH_TEXT_ALLOW_UNC === 'true' };
}

/** Dis adres izinli mi? (bosluk/kontrol karakteri, sema disi, goreli adres -> hayir) */
export function isAllowedHref(href, env = process.env) {
  const v = String(href ?? '').trim();
  // eslint-disable-next-line no-control-regex
  if (!v || v.length > 2048 || /[\u0000-\u001f\u007f\s]/.test(v)) return false;
  const { schemes, unc } = linkSchemes(env);
  if (unc && /^\\\\[A-Za-z0-9._$-]+\\[^\\<>"|?*]+/.test(v)) return true;
  const m = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(v);
  if (!m) return false;
  const scheme = m[1].toLowerCase();
  if (!schemes.includes(scheme)) return false;
  if ((scheme === 'http' || scheme === 'https') && !/^https?:\/\/[^/\s]+/i.test(v)) return false;
  return true;
}

const ALIGN = /^(left|right|center|justify)$/;
const VALIGN = /^(top|middle|bottom)$/;
const WIDTH = /^(\d{1,4}px|(100|\d{1,2})(\.\d{1,2})?%)$/;
const SPAN = (v) => /^\d{1,3}$/.test(String(v).trim()) && Number(v) >= 1 && Number(v) <= 100;
const DATA_IMG = /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i;

// Opaque JSON, never markup. Buffer.from alone tolerates padding, garbage and noncanonical bits.
function validDiagram(value) {
  if (!value || value.length > 65536 || !/^[A-Za-z0-9_-]+$/.test(value)) return false;
  const bytes = Buffer.from(value, 'base64url');
  if (bytes.toString('base64url') !== value || !isUtf8(bytes)) return false;
  try {
    JSON.parse(bytes.toString('utf8'));
    return true;
  } catch {
    return false;
  }
}

const keepIfValid = (attribs, key, ok) => {
  if (attribs[key] === undefined) return;
  if (!ok(String(attribs[key]).trim())) delete attribs[key];
  else attribs[key] = String(attribs[key]).trim();
};

function buildOptions(env) {
  const limits = richTextLimits(env);
  return {
    allowedTags: [
      // eski kume (geri uyum)
      'b',
      'i',
      'u',
      'strong',
      'em',
      'span',
      'div',
      'p',
      'br',
      'ul',
      'ol',
      'li',
      'font',
      'img',
      // Asama 6
      's',
      'strike',
      'del',
      'sub',
      'sup',
      'code',
      'h3',
      'h4',
      'h5',
      'h6',
      'blockquote',
      'hr',
      'a',
      'table',
      'caption',
      'colgroup',
      'col',
      'thead',
      'tbody',
      'tfoot',
      'tr',
      'th',
      'td',
    ],
    allowedAttributes: {
      '*': ['style'],
      font: ['color', 'face', 'size'],
      img: ['src', 'alt', 'width', 'height', 'data-file-id', 'data-gitsis-diagram'],
      a: ['href', 'rel', 'data-item-id', 'data-doc-id', 'data-node-id'],
      table: ['data-docx-grid'],
      td: ['colspan', 'rowspan', 'data-docx-fill'],
      th: ['colspan', 'rowspan', 'scope', 'data-docx-fill'],
      col: ['span'],
      colgroup: ['span'],
      ol: ['start', 'type'],
    },
    transformTags: {
      h1: 'h3',
      h2: 'h3',
      font: (tagName, attribs) => {
        const out = { ...attribs };
        if (out.color !== undefined && !/^(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20})$/.test(String(out.color).trim()))
          delete out.color;
        if (out.size !== undefined && !/^[+-]?[1-7]$/.test(String(out.size).trim())) delete out.size;
        if (out.face !== undefined && !/^[\w\s,'"-]{1,80}$/.test(String(out.face))) delete out.face;
        return { tagName, attribs: out };
      },
      img: (tagName, attribs) => {
        const out = { ...attribs };
        for (const k of ['width', 'height']) {
          if (out[k] === undefined) continue;
          const v = String(out[k]).trim();
          // Yalniz makul piksel/yuzde; 99999 gibi sayfa tasiran degerler atilir.
          if (
            !/^\d{1,4}%?$/.test(v) ||
            (!v.endsWith('%') && Number(v) > 4096) ||
            (v.endsWith('%') && Number(v.slice(0, -1)) > 100)
          )
            delete out[k];
        }
        if (out['data-file-id'] !== undefined) {
          const id = String(out['data-file-id']).trim();
          if (UUID_RE.test(id)) {
            out['data-file-id'] = id.toLowerCase();
            delete out.src; // kutuphane gorseli: kaynak her zaman sunucu rotasi
          } else delete out['data-file-id'];
        }
        if (out.alt !== undefined) out.alt = String(out.alt).slice(0, 300);
        const diagram = out['data-gitsis-diagram'];
        delete out['data-gitsis-diagram'];
        if (validDiagram(diagram) && (out['data-file-id'] || /^data:image\/png;base64,/i.test(out.src)))
          out['data-gitsis-diagram'] = diagram;
        return { tagName, attribs: out };
      },
      a: (tagName, attribs) => {
        const out = {};
        const item = String(attribs['data-item-id'] ?? '').trim();
        const doc = String(attribs['data-doc-id'] ?? '').trim();
        const node = String(attribs['data-node-id'] ?? '').trim();
        if (UUID_RE.test(item)) out['data-item-id'] = item.toLowerCase();
        else if (UUID_RE.test(doc)) {
          out['data-doc-id'] = doc.toLowerCase();
          if (UUID_RE.test(node)) out['data-node-id'] = node.toLowerCase();
        } else if (isAllowedHref(attribs.href, env)) {
          out.href = String(attribs.href).trim();
          out.rel = 'noopener noreferrer';
        }
        // Gecerli hedefi olmayan baglanti metne (span) indirgenir.
        if (!Object.keys(out).length) return { tagName: 'span', attribs: {} };
        return { tagName, attribs: out };
      },
      table: (tagName, attribs) => {
        keepIfValid(attribs, 'data-docx-grid', validDocxGrid);
        return { tagName, attribs };
      },
      td: cellTransform,
      th: (tagName, attribs) => {
        const r = cellTransform(tagName, attribs);
        if (attribs.scope !== undefined && /^(row|col|rowgroup|colgroup)$/.test(String(attribs.scope).trim()))
          r.attribs.scope = String(attribs.scope).trim();
        else delete r.attribs.scope;
        return r;
      },
      col: (tagName, attribs) => {
        const out = { ...attribs };
        keepIfValid(out, 'span', SPAN);
        return { tagName, attribs: out };
      },
      colgroup: (tagName, attribs) => {
        const out = { ...attribs };
        keepIfValid(out, 'span', SPAN);
        return { tagName, attribs: out };
      },
      ol: (tagName, attribs) => {
        const out = { ...attribs };
        keepIfValid(out, 'start', (v) => /^\d{1,4}$/.test(v));
        keepIfValid(out, 'type', (v) => /^[AaIi]$/.test(v));
        return { tagName, attribs: out };
      },
    },
    allowedStyles: {
      '*': {
        color: [/^#[0-9a-fA-F]{3,8}$/, /^rgb\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\)$/],
        'font-family': [/^[\w\s,'"-]+$/],
        'font-size': [/^\d+(px|pt)?$/],
        'text-decoration': [/^underline$/, /^line-through$/],
        'font-weight': [/^(bold|normal|\d+)$/],
        'font-style': [/^italic$/],
        'text-align': [ALIGN],
      },
      td: { 'text-align': [ALIGN], 'vertical-align': [VALIGN], width: [WIDTH] },
      th: { 'text-align': [ALIGN], 'vertical-align': [VALIGN], width: [WIDTH] },
      col: { width: [WIDTH] },
      table: { width: [WIDTH] },
    },
    allowedSchemes: [],
    allowedSchemesByTag: { img: ['data'] },
    // href ayrica isAllowedHref ile (a donusumunde) denetlenir; burada tekrar
    // sema denetimine sokulmaz (UNC gibi semasiz degerler icin).
    allowedSchemesAppliedToAttributes: ['src', 'cite'],
    allowProtocolRelative: false,
    disallowedTagsMode: 'discard',
    nestingLimit: limits.nestingLimit,
    // Gorsel ya kutuphane kimligi ya da sinir icinde gomulu raster base64 olmali.
    exclusiveFilter: (frame) => {
      if (frame.tag !== 'img') return false;
      if (frame.attribs['data-file-id']) return false;
      const src = frame.attribs.src || '';
      if (!DATA_IMG.test(src)) return true;
      const b64 = src.slice(src.indexOf(',') + 1).replace(/\s+/g, '');
      if (Math.floor((b64.length * 3) / 4) > limits.maxInlineImageBytes) return true;
      if (!frame.attribs['data-gitsis-diagram']) return false;
      return !matchesPngShape(Buffer.from(b64, 'base64'));
    },
  };
}

function cellTransform(tagName, attribs) {
  const out = { ...attribs };
  keepIfValid(out, 'data-docx-fill', validDocxFill);
  keepIfValid(out, 'colspan', SPAN);
  keepIfValid(out, 'rowspan', (v) => /^\d{1,4}$/.test(String(v).trim()) && Number(v) >= 1 && Number(v) <= 2000);
  if (out.colspan === '1') delete out.colspan;
  if (out.rowspan === '1') delete out.rowspan;
  return { tagName, attribs: out };
}

// Gercek HTML etiketi OLABILECEK adlar (izinli + tehlikeli/izinsiz bilinenler).
// Bu listede olmayan "<Pmax", "<alpha>", "<b)" gibi dizgeler etiket degil duz
// metindir (FE-01): sanitize-html bunlari sessizce silerdi, burada `&lt;` olarak
// kacislanir. Listedeki ama izinli olmayan etiketler (script, iframe...) yine
// sanitize-html tarafindan temizlenir.
const KNOWN_TAGS = new Set(
  (
    'a abbr address area article aside audio b base bdi bdo blockquote body br button canvas caption center cite ' +
    'code col colgroup data dd del details dfn dialog div dl dt em embed fieldset figcaption figure font footer ' +
    'form frame frameset h1 h2 h3 h4 h5 h6 head header hr html i iframe img input ins kbd label legend li link ' +
    'main map mark math menu meta meter nav noscript object ol optgroup option output p param picture pre ' +
    'progress q rp rt ruby s samp script section select slot small source span strike strong style sub summary ' +
    'sup svg table tbody td template textarea tfoot th thead time title tr track tt u ul var video wbr xmp'
  ).split(' '),
);

function escapeNonTags(html) {
  return html.replace(/<(\/?)([a-zA-Z][a-zA-Z0-9-]*)(?=[\s/>])|<(?!!|\?)/g, (m, slash, name) => {
    if (name !== undefined && KNOWN_TAGS.has(name.toLowerCase())) return m;
    return '&lt;' + (slash || '') + (name || '');
  });
}

let cached = null;
function optionsFor(env) {
  const key = [
    env.RICH_TEXT_LINK_SCHEMES,
    env.RICH_TEXT_ALLOW_UNC,
    env.RICH_TEXT_INLINE_IMAGE_MAX_BYTES,
    env.RICH_TEXT_NESTING_LIMIT,
  ].join('|');
  if (!cached || cached.key !== key) cached = { key, opts: buildOptions(env) };
  return cached.opts;
}

/**
 * Bir aciklama (description) / govde alanindaki HTML'i guvenli hale getirir.
 * Sinir asimi (karakter / tablo hucresi) 413 RICH_TEXT_TOO_LARGE firlatir.
 */
export function cleanRichText(html, env = process.env) {
  if (!html) return '';
  const s = String(html);
  const limits = richTextLimits(env);
  if (s.length > limits.maxChars)
    throw Object.assign(new Error(`Zengin metin en fazla ${limits.maxChars} karakter olabilir.`), {
      status: 413,
      code: 'RICH_TEXT_TOO_LARGE',
    });
  const out = sanitizeHtml(escapeNonTags(s), optionsFor(env));
  if (out.includes('<t')) {
    const cells = (out.match(/<t[dh][\s>]/g) || []).length;
    if (cells > limits.maxCells)
      throw Object.assign(new Error(`Bir metindeki tablo hücresi sayısı en fazla ${limits.maxCells} olabilir.`), {
        status: 413,
        code: 'RICH_TEXT_TOO_LARGE',
      });
  }
  return out;
}

export { UUID_RE };
