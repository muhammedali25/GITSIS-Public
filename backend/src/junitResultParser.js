import { XMLParser } from 'fast-xml-parser';
import { checkWellFormed } from './xmlCheck.js';

export const JUNIT_MAX_BYTES = 5 * 1024 * 1024;
export const JUNIT_MAX_ROWS = 200;

const bad = (message, code = 'JUNIT_INVALID_XML', status = 400) => Object.assign(new Error(message), { code, status });
const malformed = () => bad('JUnit XML dosyası geçerli değil.');
const nameOf = (node) => Object.keys(node).find((key) => !key.startsWith('#') && key !== ':@');
const localName = (name) => name?.split(':').at(-1);
// eslint-disable-next-line no-control-regex
const INVALID_LABEL = /[\u0000-\u001F\u007F]/u;

function readLabel(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.length > 500 || INVALID_LABEL.test(text)) throw malformed();
  return text || null;
}

function readCase(node, children, index) {
  const name = readLabel(node[':@']?.['@_name']);
  const externalId = readLabel(node[':@']?.['@_id']);
  const tags = new Set(children.map((child) => localName(nameOf(child))));
  const failed = tags.has('error') || tags.has('failure');
  const skipped = tags.has('skipped');
  if (skipped && failed) throw malformed();
  if (skipped) return { index, name, externalId, sourceResult: 'skipped', result: 'Blocked' };
  if (failed)
    return { index, name, externalId, sourceResult: tags.has('error') ? 'error' : 'failure', result: 'Failed' };
  return { index, name, externalId, sourceResult: 'passed', result: 'Passed' };
}

export function parseJunitResults(buffer) {
  if (!buffer?.byteLength) throw bad('JUnit XML dosyası boş.', 'JUNIT_EMPTY');
  if (buffer.byteLength > JUNIT_MAX_BYTES)
    throw bad('JUnit XML dosyasının boyutu 5 MiB sınırını aşıyor.', 'JUNIT_LIMIT', 413);
  let xml;
  try {
    xml = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    throw malformed();
  }
  const form = checkWellFormed(xml);
  if (!form.ok) {
    if (form.error.includes('DOCTYPE/ENTITY'))
      throw bad('JUnit XML dosyasında DOCTYPE veya ENTITY bildirimi kullanılamaz.', 'JUNIT_XML_DECLARATION');
    throw malformed();
  }
  if (!['testsuite', 'testsuites'].includes(localName(form.root))) throw malformed();

  let nodes;
  try {
    nodes = new XMLParser({
      preserveOrder: true,
      ignoreAttributes: false,
      ignorePiTags: true,
      parseAttributeValue: false,
      parseTagValue: false,
      trimValues: false,
      htmlEntities: true,
      maxNestedTags: 64,
    }).parse(xml);
  } catch {
    throw malformed();
  }

  const rows = [];
  function walk(elements, withinSuite = false) {
    for (const node of elements) {
      const key = nameOf(node);
      const tag = localName(key);
      if (tag === 'testsuite' || tag === 'testsuites') walk(node[key], tag === 'testsuite');
      if (tag !== 'testcase' || !withinSuite) continue;
      if (rows.length >= JUNIT_MAX_ROWS)
        throw bad('JUnit XML dosyasında en fazla 200 test sonucu olabilir.', 'JUNIT_LIMIT', 413);
      rows.push(readCase(node, node[key], rows.length));
    }
  }
  walk(nodes);
  if (!rows.length) throw bad('JUnit XML dosyasında test sonucu yok.', 'JUNIT_EMPTY');
  return rows;
}
