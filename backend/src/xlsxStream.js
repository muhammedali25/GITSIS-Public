// ============================================================================
//  xlsxStream.js  —  Minimal, AKISLI .xlsx yazici (PERF-08).
//
//  NEDEN ExcelJS WorkbookWriter DEGIL: kurulu exceljs (archiver 4) akisli
//  yazicisi bu Node surumunde merkezi dizinde CRC/boyutu 0 yazan BOZUK arsiv
//  uretiyor (Excel acmaz, ExcelJS kendisi geri okurken takiliyor). Bu modul
//  zipUtil.ZipStreamWriter uzerinde calisir: satirlar uretildikce DEFLATE'li
//  olarak istege yazilir; bellekte yalnizca ~64 KB tampon bulunur.
//
//  Kapsam (bu uygulamanin export'larina yetecek kadar): coklu sayfa, sutun
//  genisligi, bicim kimlikleri (baslik/kalin), hucre birlestirme, metin ve
//  sayi hucreleri (inlineStr — paylasimli string tablosu gerekmez).
//  Hucre degerleri: string | number | null/'' (bos hucre yazilmaz).
// ============================================================================
import { ZipStreamWriter } from './zipUtil.js';

// Excel hucre metin siniri.
export const MAX_CELL_CHARS = 32767;
// XML 1.0'da gecersiz kontrol karakterleri.
// eslint-disable-next-line no-control-regex
const BAD_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g;

export const xmlEscape = (s) =>
  String(s)
    .replace(BAD_XML, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export function colName(index) {
  // 0 -> A, 25 -> Z, 26 -> AA
  let n = index + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

// Excel üst ve alt bilgi metninin sınırı.
const MAX_BANNER_CHARS = 255;

/** Yazdırılan her sayfanın üstüne ve altına damga. Metindeki '&' Excel'de komut başlatır, çiftlenir. */
function bannerXml(banner) {
  const fit = (limit) => {
    let out = '';
    for (const ch of String(banner).replace(/[\r\n]+/g, ' ')) {
      const part = ch === '&' ? '&&' : ch;
      if (out.length + part.length > limit) break;
      out += part;
    }
    return out;
  };
  // Alt bilgi sayfa numarasını da taşır. Bölüm komutları sınıra dahildir.
  const [head, bold, tail] = ['&C', '&B', '&R&P / &N'];
  const top = head + bold + fit(MAX_BANNER_CHARS - head.length - bold.length);
  const bottom = head + fit(MAX_BANNER_CHARS - head.length - tail.length) + tail;
  return `<headerFooter><oddHeader>${xmlEscape(top)}</oddHeader><oddFooter>${xmlEscape(bottom)}</oddFooter></headerFooter>`;
}

// Bicim kimlikleri (styles.xml cellXfs sirasi).
// 2b-2: UNLOCKED (korumali sayfada duzenlenebilir hucre) ve READONLY (gri, kilitli hucre).
export const XLSX_STYLE = {
  DEFAULT: 0,
  HEADER_BLUE: 1,
  HEADER_NAVY: 2,
  TITLE: 3,
  UNLOCKED: 4,
  READONLY: 5,
  WRAPPED: 6,
  WRAPPED_HEADER_BLUE: 7,
};

const STYLES_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<fonts count="3">' +
  '<font><sz val="11"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="14"/><name val="Calibri"/></font>' +
  '</fonts>' +
  '<fills count="5">' +
  '<fill><patternFill patternType="none"/></fill>' +
  '<fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FF366092"/></patternFill></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FF203864"/></patternFill></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FFE7E6E6"/></patternFill></fill>' +
  '</fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="8">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
  '<xf numFmtId="0" fontId="1" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
  '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyProtection="1"><protection locked="0"/></xf>' +
  '<xf numFmtId="0" fontId="0" fillId="4" borderId="0" xfId="0" applyFill="1"/>' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
  '</cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  '</styleSheet>';

export class XlsxStreamWriter {
  /**
   * @param {import('node:stream').Writable} out
   * @param {string[]} sheetNames sayfa adlari (addSheet bu sirayla cagrilmali)
   */
  constructor(out, sheetNames, sheetStates = {}) {
    this.zip = new ZipStreamWriter(out);
    this.sheets = sheetNames.map((name, i) => ({
      name,
      file: `xl/worksheets/sheet${i + 1}.xml`,
      state: sheetStates[name] || null,
    }));
    this.next = 0;
    this.rows = 0; // toplam yazilan satir (rapor)
  }

  /**
   * Bir sayfa yazar. `fill(sheet)` icinde `await sheet.addRow(values, style)` ve
   * `sheet.merge('A2:A3')` cagrilir. Sayfalar sirayla yazilir (birbirine
   * karistirilamaz).
   * @param {string} name
   * @param {{ widths?: number[], hiddenCols?: number[], freezeHeader?: boolean, freezeFirstColumn?: boolean, autoFilter?: boolean, protect?: boolean, fitToWidth?: boolean, landscape?: boolean, paperSize?: 'A3'|'A4', narrowMargins?: boolean, banner?: string|(() => string) }} opts
   *   hiddenCols: gizlenecek sutun indeksleri (0-tabanli); freezeHeader: ilk satir sabit;
   *   fitToWidth: yazdırırken tüm sütunları tek sayfa genişliğine sığdır, yüksekliği sınırlama.
   *   protect: sayfa korumasi (parolasiz; UNLOCKED stilindeki hucreler duzenlenebilir).
   *   banner: üst ve alt bilgideki gizlilik damgası. İşlev verilirse sayfa bitince çağrılır.
   * @param {(sheet:{addRow:Function, merge:Function, rowNumber:()=>number}) => Promise<void>} fill
   */
  async addSheet(name, opts, fill) {
    const sheetDef = this.sheets[this.next++];
    if (!sheetDef || sheetDef.name !== name) throw new Error(`Beklenmeyen sayfa sirasi: ${name}`);
    const file = sheetDef.file;
    const widths = opts?.widths || [];
    await this.zip.addEntry(file, async (write) => {
      let buf = '';
      const flush = async (force = false) => {
        if (buf.length >= 65536 || (force && buf.length)) {
          const chunk = buf;
          buf = '';
          await write(chunk);
        }
      };
      let rowNo = 0;
      let usedColumns = 0;
      const merges = [];
      buf +=
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        (opts?.fitToWidth ? '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' : '') +
        (opts?.freezeFirstColumn && opts?.freezeHeader
          ? '<sheetViews><sheetView workbookViewId="0"><pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>'
          : opts?.freezeHeader
            ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft"/></sheetView></sheetViews>'
            : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>') +
        '<sheetFormatPr defaultRowHeight="15"/>';
      const hidden = new Set(opts?.hiddenCols || []);
      if (widths.length || hidden.size) {
        const n = Math.max(widths.length, ...[...hidden].map((h) => h + 1), 0);
        let cols = '';
        for (let i = 0; i < n; i++) {
          const w = widths[i] ?? 12;
          cols += `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"${hidden.has(i) ? ' hidden="1"' : ''}/>`;
        }
        buf += `<cols>${cols}</cols>`;
      }
      buf += '<sheetData>';
      const sheet = {
        rowNumber: () => rowNo,
        merge: (range) => merges.push(range),
        addRow: async (values, style = XLSX_STYLE.DEFAULT, height) => {
          if (rowNo >= 1048576 || values.length > 16384)
            throw Object.assign(new Error('Excel sayfasının satır veya sütun sınırı aşıldı.'), { status: 413 });
          usedColumns = Math.max(usedColumns, values.length);
          rowNo += 1;
          this.rows += 1;
          let cells = '';
          for (let c = 0; c < values.length; c++) {
            const v = values[c];
            // `style` tek sayi ya da hucre basina dizi olabilir; bicimli bos hucre (UNLOCKED / READONLY)
            // yine de yazilir (korumali sayfada bos hucrenin de duzenlenebilmesi icin).
            const sty = Array.isArray(style) ? (style[c] ?? XLSX_STYLE.DEFAULT) : style;
            const ref = `${colName(c)}${rowNo}`;
            const s = sty ? ` s="${sty}"` : '';
            if (v === null || v === undefined || v === '') {
              if (sty) cells += `<c r="${ref}"${s}/>`;
              continue;
            }
            if (typeof v === 'number' && Number.isFinite(v)) cells += `<c r="${ref}"${s}><v>${v}</v></c>`;
            else {
              const raw = String(v);
              if (raw.length > MAX_CELL_CHARS)
                throw Object.assign(new Error(`Excel hücresi ${ref} için metin sınırı aşıldı.`), { status: 413 });
              const escaped = raw
                .replace(/_x[0-9a-f]{4}_/gi, (m) => '_x005F_' + m.slice(1))
                .replace(BAD_XML, (ch) => '_x' + ch.charCodeAt(0).toString(16).padStart(4, '0') + '_');
              const text = xmlEscape(escaped).replace(/\r/g, '&#13;');
              cells += `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`;
            }
          }
          const size = Number.isFinite(height) && height > 0 ? ` ht="${Math.min(409, height)}" customHeight="1"` : '';
          buf += `<row r="${rowNo}"${size}>${cells}</row>`;
          await flush();
        },
      };
      await fill(sheet);
      buf += '</sheetData>';
      if (opts?.protect)
        buf +=
          '<sheetProtection sheet="1" objects="1" scenarios="1" formatColumns="0" formatRows="0" sort="0" autoFilter="0"/>';
      if (opts?.autoFilter && usedColumns && rowNo) buf += `<autoFilter ref="A1:${colName(usedColumns - 1)}${rowNo}"/>`;
      if (merges.length) {
        buf += `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`;
      }
      if (opts?.narrowMargins)
        buf += '<pageMargins left="0.3" right="0.3" top="0.4" bottom="0.4" header="0.2" footer="0.2"/>';
      if (opts?.fitToWidth) {
        const paper = opts.paperSize === 'A3' ? ' paperSize="8"' : opts.paperSize === 'A4' ? ' paperSize="9"' : '';
        buf += `<pageSetup${paper} orientation="${opts.landscape ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>`;
      }
      const banner = typeof opts?.banner === 'function' ? opts.banner() : opts?.banner;
      if (banner) buf += bannerXml(banner);
      buf += '</worksheet>';
      await flush(true);
    });
  }

  /** Paket parcalarini (sayfalardan ONCE) yazar. Ilk addSheet'ten once cagrilmali. */
  async start() {
    const n = this.sheets.length;
    const ct =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      this.sheets
        .map(
          (s) =>
            `<Override PartName="/${s.file}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
        )
        .join('') +
      '</Types>';
    const rels =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>';
    const wb =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets>' +
      this.sheets
        .map(
          (s, i) =>
            `<sheet name="${xmlEscape(s.name.slice(0, 31))}" sheetId="${i + 1}"${s.state ? ` state="${s.state}"` : ''} r:id="rId${i + 1}"/>`,
        )
        .join('') +
      '</sheets></workbook>';
    const wbRels =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      this.sheets
        .map(
          (s, i) =>
            `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
        )
        .join('') +
      `<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      '</Relationships>';
    await this.zip.addFile('[Content_Types].xml', ct);
    await this.zip.addFile('_rels/.rels', rels);
    await this.zip.addFile('xl/workbook.xml', wb);
    await this.zip.addFile('xl/_rels/workbook.xml.rels', wbRels);
    await this.zip.addFile('xl/styles.xml', STYLES_XML);
  }

  /** Arsivi kapatir (merkezi dizin + out.end()). */
  finish() {
    return this.zip.finish();
  }
}
