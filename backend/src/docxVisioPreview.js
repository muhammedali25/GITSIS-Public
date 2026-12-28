import { attribute, bytesDigest, docxRaster, openDocxPackage } from './docxSafePackage.js';
import { hiddenRun } from './docxSourceContent.js';

// Word includes a static GDI image alongside some Visio objects. Only use
// the displayed preview from an imported document, never its application data.
function previewId(node) {
  const one = (at, name) => {
    const found = at?.children?.filter((child) => child.name === name);
    return found?.length === 1 ? found[0] : null;
  };
  const object = one(node, 'foreign:OLEObject');
  const shape = one(node, 'v:shape');
  const image = one(shape, 'v:imagedata');
  if (
    !object ||
    !image ||
    !/^Visio\.Drawing(?:\.\d+)?$/i.test(attribute(object, 'ProgID') || '') ||
    attribute(object, 'Type') !== 'Embed' ||
    attribute(object, 'DrawAspect') !== 'Content' ||
    attribute(shape, 'id') !== attribute(object, 'ShapeID') ||
    shape.children.some((child) => child.name === 'v:textbox') ||
    /(?:visibility\s*:\s*hidden|display\s*:\s*none)/i.test(attribute(shape, 'style') || '') ||
    attribute(image, 'src') ||
    attribute(image, 'r:href') ||
    [...image.attrs.keys()].some((name) => name.startsWith('crop'))
  )
    return null;
  return attribute(image, 'r:id');
}

function* visibleObjects(node, inCell = false) {
  if (node.name === 'w:del' || node.name === 'w:moveFrom' || hiddenRun(node)) return;
  if (node.name === 'w:object') {
    if (inCell) yield node;
    return;
  }
  for (const child of node.children || []) yield* visibleObjects(child, inCell || node.name === 'w:tc');
}

async function renderPreview(bytes) {
  // No WMF, compressed streams, oversized pages or unbounded record lists.
  if (
    !bytes ||
    bytes.length < 88 ||
    bytes.readUInt32LE() !== 1 ||
    bytes.readUInt32LE(40) !== 0x464d4520 ||
    bytes.readUInt32LE(48) !== bytes.length ||
    bytes.readUInt32LE(52) > 50000
  )
    return null;
  const width = bytes.readInt32LE(16) - bytes.readInt32LE(8);
  const height = bytes.readInt32LE(20) - bytes.readInt32LE(12);
  if (width <= 0 || height <= 0 || width > 8192 || height > 8192) return null;
  const { convertMetafile } = await import('emf-converter');
  const png = await convertMetafile(bytes, {
    format: 'png',
    maxWidth: 2048,
    maxHeight: 2048,
    maxCanvasDimension: 2048,
  });
  if (!png?.data?.length || png.data.length > 4 * 1024 * 1024) return null;
  const data = Buffer.from(png.data);
  const shape = docxRaster(data);
  return shape?.ext === 'png' ? { ...shape, digest: bytesDigest(data), data } : null;
}

export async function prepareVisioPackage(bytes) {
  const pkg = openDocxPackage(bytes, { ingestion: true });
  const visioPreviews = new WeakMap();
  const converted = new Map();
  const rendered = new Map();
  let outputBytes = 0;
  for (const node of visibleObjects(pkg.body)) {
    const id = previewId(node);
    if (!id) continue;
    if (!converted.has(id)) {
      if (converted.size >= 16) continue;
      converted.set(id, null);
      try {
        const asset = await renderPreview(pkg.readPreview(id));
        if (!asset || outputBytes + asset.data.length > 12 * 1024 * 1024) continue;
        outputBytes += asset.data.length;
        const handle = Symbol('Word preview');
        rendered.set(handle, asset);
        converted.set(id, handle);
      } catch {
        // The standard drawing warning and review gate still apply.
        continue;
      }
    }
    const handle = converted.get(id);
    if (handle) visioPreviews.set(node, { id: handle, layout: true, alt: 'Visio' });
  }
  return { ...pkg, visioPreviews, imageOf: (id) => rendered.get(id) || pkg.imageOf(id) };
}
