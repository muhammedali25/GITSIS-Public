// ============================================================================
//  xmlCheck.js — 7a: bagimliliksiz, KUCUK XML iyi-bicimlilik denetcisi.
//
//  Word sablonu yuklemede (docxTemplate.js) ve testlerde uretilen her .docx
//  parcasinin "iyi bicimli" oldugunu dogrulamak icin kullanilir. Tam bir XML
//  ayristiricisi DEGILDIR; yalniz su kurallari uygular:
//    - etiketler dengeli ve dogru ic ice (</a> yalniz acik <a>'yi kapatir)
//    - oznitelik sozdizimi: ad="..." | ad='...' ve ayni oznitelik iki kez yok
//    - varlik referanslari: yalniz &amp; &lt; &gt; &quot; &apos; &#n; &#xh;
//    - DOCTYPE / ENTITY bildirimi YOK (dis varlik cozumleme riski: reddedilir)
//    - tek kok eleman; kok disinda yalniz bildirim, yorum ve bosluk
//    - XML 1.0'da yasak kontrol karakterleri yok
//  Hata: { ok:false, error, offset } — ilk hatada durur.
// ============================================================================

const NAME = /^[A-Za-z_][\w.\-:]*$/;
// eslint-disable-next-line no-control-regex
const BAD_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/;
const ENTITY = /&(?:amp|lt|gt|quot|apos|#\d{1,7}|#x[0-9a-fA-F]{1,6});/y;

function checkText(s, base) {
  const bad = BAD_CHARS.exec(s);
  if (bad) return { ok: false, error: 'Yasak kontrol karakteri.', offset: base + bad.index };
  let i = s.indexOf('&');
  while (i >= 0) {
    ENTITY.lastIndex = i;
    if (!ENTITY.test(s)) return { ok: false, error: 'Geçersiz varlık referansı.', offset: base + i };
    i = s.indexOf('&', i + 1);
  }
  if (s.includes('<'))
    return { ok: false, error: "Metinde kaçışlanmamış '<' karakteri.", offset: base + s.indexOf('<') };
  return null;
}

function checkAttributes(src, base) {
  const seen = new Set();
  let i = 0;
  while (i < src.length) {
    while (i < src.length && /\s/.test(src[i])) i++;
    if (i >= src.length) break;
    const m = /^([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/.exec(src.slice(i));
    if (!m) return { ok: false, error: 'Geçersiz öznitelik söz dizimi.', offset: base + i };
    if (!NAME.test(m[1])) return { ok: false, error: `Geçersiz öznitelik adı: ${m[1]}`, offset: base + i };
    if (seen.has(m[1])) return { ok: false, error: `Yinelenen öznitelik: ${m[1]}`, offset: base + i };
    seen.add(m[1]);
    const value = m[3] ?? m[4] ?? '';
    const t = checkText(value.replace(/>/g, ''), base + i);
    if (t) return t;
    if (value.includes('<')) return { ok: false, error: "Öznitelikte '<' karakteri.", offset: base + i };
    i += m[0].length;
  }
  return null;
}

/** @returns {{ok:true, root:string}|{ok:false, error:string, offset:number}} */
export function checkWellFormed(input) {
  const xml = Buffer.isBuffer(input) ? input.toString('utf8') : String(input ?? '');
  const stack = [];
  let root = null;
  let rootClosed = false;
  let i = 0;
  const n = xml.length;
  if (xml.charCodeAt(0) === 0xfeff) i = 1;
  while (i < n) {
    const lt = xml.indexOf('<', i);
    const text = lt < 0 ? xml.slice(i) : xml.slice(i, lt);
    if (text) {
      if (!stack.length && text.trim()) return { ok: false, error: 'Kök öğenin dışında metin.', offset: i };
      const t = checkText(text, i);
      if (t) return t;
    }
    if (lt < 0) break;
    if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt + 4);
      if (end < 0) return { ok: false, error: 'Kapanmamış yorum.', offset: lt };
      i = end + 3;
      continue;
    }
    if (xml.startsWith('<![CDATA[', lt)) {
      if (!stack.length) return { ok: false, error: 'Kök öğenin dışında CDATA.', offset: lt };
      const end = xml.indexOf(']]>', lt + 9);
      if (end < 0) return { ok: false, error: 'Kapanmamış CDATA.', offset: lt };
      i = end + 3;
      continue;
    }
    if (xml.startsWith('<!', lt)) return { ok: false, error: 'DOCTYPE/ENTITY bildirimine izin verilmez.', offset: lt };
    if (xml.startsWith('<?', lt)) {
      const end = xml.indexOf('?>', lt + 2);
      if (end < 0) return { ok: false, error: 'Kapanmamış işleme talimatı.', offset: lt };
      i = end + 2;
      continue;
    }
    // Etiket sonu: tirnak icindeki '>' atlanir.
    let j = lt + 1;
    let quote = null;
    while (j < n) {
      const c = xml[j];
      if (quote) {
        if (c === quote) quote = null;
      } else if (c === '"' || c === "'") quote = c;
      else if (c === '>') break;
      j++;
    }
    if (j >= n) return { ok: false, error: 'Kapanmamış etiket.', offset: lt };
    const body = xml.slice(lt + 1, j);
    if (body.startsWith('/')) {
      const name = body.slice(1).trim();
      const open = stack.pop();
      if (open !== name)
        return { ok: false, error: `Uyumsuz kapanış etiketi: </${name}> (açık: ${open || '-'})`, offset: lt };
      if (!stack.length) rootClosed = true;
    } else {
      const selfClose = body.endsWith('/');
      const inner = selfClose ? body.slice(0, -1) : body;
      const m = /^([^\s/>]+)/.exec(inner);
      if (!m || !NAME.test(m[1])) return { ok: false, error: 'Geçersiz etiket adı.', offset: lt };
      const a = checkAttributes(inner.slice(m[1].length), lt + 1 + m[1].length);
      if (a) return a;
      if (!stack.length) {
        if (rootClosed || root) return { ok: false, error: 'Birden çok kök öğe.', offset: lt };
        root = m[1];
      }
      if (!selfClose) stack.push(m[1]);
      else if (!stack.length) rootClosed = true;
    }
    i = j + 1;
  }
  if (stack.length) return { ok: false, error: `Kapanmamış öğe: <${stack.at(-1)}>`, offset: n };
  if (!root) return { ok: false, error: 'Kök öğe yok.', offset: 0 };
  return { ok: true, root };
}
