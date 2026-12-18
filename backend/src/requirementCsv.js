const fail = (code, message) => Object.assign(new Error(message), { code, status: 400 });
const separators = [',', ';', '\t'];
const supported = ['utf-8', 'windows-1254', 'utf-16le', 'utf-16be'];

function decode(bytes, requested) {
  const bom =
    bytes[0] === 255 && bytes[1] === 254
      ? 'utf-16le'
      : bytes[0] === 254 && bytes[1] === 255
        ? 'utf-16be'
        : bytes.subarray(0, 3).toString('hex') === 'efbbbf'
          ? 'utf-8'
          : null;
  let encoding = requested && requested !== 'auto' ? requested : bom || 'utf-8';
  if (!supported.includes(encoding) || (bom && bom !== encoding))
    throw fail('IMPORT_ENCODING', 'Dosyanın karakter kodlamasını kontrol edin.');
  let text;
  try {
    text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    if (bom || (requested && requested !== 'auto')) throw fail('IMPORT_ENCODING', 'Karakter kodlaması uyuşmuyor.');
    encoding = 'windows-1254';
    text = new TextDecoder(encoding).decode(bytes);
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffd]/.test(text))
    throw fail('IMPORT_ENCODING', 'CSV okunamadı. Dosyayı metin olarak ve doğru karakter kodlamasıyla kaydedin.');
  return { text, encoding };
}

function delimiterOf(text) {
  // Score consistent field counts across complete logical records, excluding quoted content.
  let quoted = false;
  const samples = [];
  let counts = [0, 0, 0];
  for (let i = 0; i < text.length && samples.length < 32; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') i++;
      else quoted = !quoted;
    } else if (!quoted && (ch === '\r' || ch === '\n')) {
      samples.push(counts);
      counts = [0, 0, 0];
      if (ch === '\r' && text[i + 1] === '\n') i++;
    } else if (!quoted && separators.includes(ch)) counts[separators.indexOf(ch)]++;
  }
  samples.push(counts);
  const scores = separators.map((_, c) => {
    const frequencies = new Map();
    for (const row of samples) if (row[c]) frequencies.set(row[c], (frequencies.get(row[c]) || 0) + 1);
    return Math.max(0, ...frequencies.values());
  });
  return separators[scores.indexOf(Math.max(...scores))];
}

export function csvSheet(bytes, { maxRows, maxColumns, encoding: requested, delimiter: choice }) {
  let { text, encoding } = decode(bytes, requested);
  const directive = /^sep=([,;\t])(?:\r\n|\n|\r)/i.exec(text);
  const manual = choice && choice !== 'auto';
  if (manual && (!separators.includes(choice) || (directive && directive[1] !== choice)))
    throw fail('IMPORT_DELIMITER', 'Ayraç seçimi dosyayla uyuşmuyor.');
  const delimiter = manual ? choice : (directive?.[1] ?? delimiterOf(text));
  if (directive) text = text.slice(directive[0].length);
  const rows = [];
  let row = [],
    field = '',
    quoted = false,
    closed = false;
  const endField = () => {
    if (row.length >= maxColumns) throw fail('IMPORT_TABLE_LIMIT', 'CSV sütun sınırı aşıldı.');
    row.push(field);
    field = '';
    closed = false;
  };
  const endRow = () => {
    if (rows.length >= maxRows) throw fail('IMPORT_TABLE_LIMIT', 'CSV satır sınırı aşıldı.');
    endField();
    rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (ch === delimiter) endField();
    else if (ch === '\r' || ch === '\n') {
      endRow();
      if (ch === '\r' && text[i + 1] === '\n') i++;
    } else if (ch === '"' && !field && !closed) quoted = true;
    else if (closed || ch === '"') throw fail('IMPORT_CSV_QUOTES', 'CSV alanındaki çift tırnakları kontrol edin.');
    else field += ch;
    if (field.length > 50000) throw fail('IMPORT_TABLE_LIMIT', 'CSV hücre metni sınırı aşıldı.');
  }
  if (quoted) throw fail('IMPORT_CSV_QUOTES', 'CSV alanındaki çift tırnak kapanmamış.');
  if (field || row.length || closed) endRow();
  return { rows, encoding, delimiter };
}
