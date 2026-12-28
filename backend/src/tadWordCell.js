// Only server-created cells may supply Word blocks. Never interpret JSON,
// user strings or template values as XML. Retain the host table's cell style.
export class TadWordCell {
  constructor(render) {
    this.render = render;
  }

  paragraphs(width, style) {
    const xml = this.render({ width: Math.max(1, width - 216), depth: 1, style });
    return xml.endsWith('</w:p>') ? xml : xml + '<w:p/>';
  }
}
