import type { WriterBlock, WriterDraft, WriterRun } from '../types/writer';

import { safeWriterColor } from './writerColors';

const encoder = new TextEncoder();
const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const officeRel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';

function xmlText(text: string): string {
  // XML 1.0 does not permit the remaining low control characters.
  return text.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
}
function runXml(run: WriterRun): string {
  const color = safeWriterColor(run.color, 'color'), highlight = safeWriterColor(run.highlight, 'highlight');
  const props = (run.bold ? '<w:b/><w:bCs/>' : '') + (run.italic ? '<w:i/><w:iCs/>' : '') + (run.underline ? '<w:u w:val="single"/>' : '') + (color ? '<w:color w:val="' + color.slice(1).toUpperCase() + '"/>' : '') + (highlight ? '<w:shd w:val="clear" w:color="auto" w:fill="' + highlight.slice(1).toUpperCase() + '"/>' : '');
  const content = run.text.split(/\r\n|\n|\r/).map((part) =>
    part.split('\t').map((segment) => '<w:t xml:space="preserve">' + xmlText(segment) + '</w:t>').join('<w:tab/>')
  ).join('<w:br/>');
  return '<w:r>' + (props ? '<w:rPr>' + props + '</w:rPr>' : '') + content + '</w:r>';
}
function paragraph(runs: WriterRun[], properties = ''): string {
  return '<w:p>' + (properties ? '<w:pPr>' + properties + '</w:pPr>' : '') + runs.map(runXml).join('') + '</w:p>';
}
function tableXml(block: Extract<WriterBlock, { kind: 'table' }>): string {
  const columns = Math.max(1, block.rows[0]?.length || 1);
  const width = Math.floor(9000 / columns);
  const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(side => '<w:' + side + ' w:val="single" w:sz="6" w:color="A6A6A6"/>').join('');
  return '<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>' + borders + '</w:tblBorders></w:tblPr>' +
    '<w:tblGrid>' + Array.from({ length: columns }, () => '<w:gridCol w:w="' + width + '"/>').join('') + '</w:tblGrid>' +
    block.rows.map(row => '<w:tr>' + row.map(cell => '<w:tc><w:tcPr><w:tcW w:w="' + width + '" w:type="dxa"/></w:tcPr>' + paragraph(cell) + '</w:tc>').join('') + '</w:tr>').join('') +
    '</w:tbl>';
}
function docxFiles(draft: WriterDraft): Record<string, string> {
  const numbers: string[] = [];
  const content = [paragraph([{ text: draft.title || 'Untitled document' }], '<w:pStyle w:val="Title"/>')];
  for (const block of draft.blocks) {
    if (block.kind === 'paragraph') {
      content.push(paragraph(block.runs, block.heading ? '<w:pStyle w:val="Heading' + block.heading + '"/>' : ''));
    } else if (block.kind === 'list') {
      const numId = numbers.length + 1;
      numbers.push('<w:num w:numId="' + numId + '"><w:abstractNumId w:val="' + (block.ordered ? 1 : 2) + '"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>');
      for (const item of block.items) content.push(paragraph(item, '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="' + numId + '"/></w:numPr>'));
    } else content.push(tableXml(block));
  }
  const style = (id: string, name: string, size: number, color: string, bold = false, headingLevel?: number) =>
    '<w:style w:type="paragraph" w:styleId="' + id + '"' + (id === 'Normal' ? ' w:default="1"' : '') + '><w:name w:val="' + name + '"/>' +
    (id !== 'Normal' ? '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/>' : '') +
    (headingLevel !== undefined ? '<w:pPr><w:keepNext/><w:outlineLvl w:val="' + headingLevel + '"/></w:pPr>' : '') +
    '<w:rPr>' + (bold ? '<w:b/><w:bCs/>' : '') + '<w:color w:val="' + color + '"/><w:sz w:val="' + size + '"/><w:szCs w:val="' + size + '"/></w:rPr></w:style>';
  const level = (id: number, format: string, text: string) =>
    '<w:abstractNum w:abstractNumId="' + id + '"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="' + format + '"/><w:lvlText w:val="' + text + '"/><w:lvlJc w:val="left"/><w:pPr><w:tabs><w:tab w:val="num" w:pos="720"/></w:tabs><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>';
  return {
    '[Content_Types].xml': XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>',
    '_rels/.rels': XML + '<Relationships xmlns="' + R_NS + '"><Relationship Id="rId1" Type="' + officeRel + 'officeDocument" Target="word/document.xml"/></Relationships>',
    'word/_rels/document.xml.rels': XML + '<Relationships xmlns="' + R_NS + '"><Relationship Id="rId1" Type="' + officeRel + 'styles" Target="styles.xml"/><Relationship Id="rId2" Type="' + officeRel + 'numbering" Target="numbering.xml"/></Relationships>',
    'word/document.xml': XML + '<w:document xmlns:w="' + W_NS + '"><w:body>' + content.join('') + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>',
    'word/styles.xml': XML + '<w:styles xmlns:w="' + W_NS + '"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Nirmala UI"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="288" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
      style('Normal', 'Normal', 24, '222222') + style('Title', 'Title', 36, '17212F', true) + style('Heading1', 'heading 1', 30, '17212F', true, 0) + style('Heading2', 'heading 2', 26, '17212F', true, 1) + style('Heading3', 'heading 3', 24, '17212F', true, 2) + '</w:styles>',
    'word/numbering.xml': XML + '<w:numbering xmlns:w="' + W_NS + '">' + level(1, 'decimal', '%1.') + level(2, 'bullet', '•') + numbers.join('') + '</w:numbering>',
  };
}

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function header(size: number): [Uint8Array<ArrayBuffer>, DataView] {
  const bytes = new Uint8Array(size);
  return [bytes, new DataView(bytes.buffer)];
}
function concat(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.byteLength, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}

/** A small standards-compliant ZIP writer (stored entries; no external dependency). */
export function createStoredZip(files: Record<string, string>): Uint8Array<ArrayBuffer> {
  const locals: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const path = encoder.encode(name), bytes = encoder.encode(content), crc = crc32(bytes);
    const [local, l] = header(30);
    l.setUint32(0, 0x04034b50, true); l.setUint16(4, 20, true); l.setUint16(6, 0x800, true); l.setUint16(12, 33, true);
    l.setUint32(14, crc, true); l.setUint32(18, bytes.length, true); l.setUint32(22, bytes.length, true); l.setUint16(26, path.length, true);
    locals.push(local, path, bytes);
    const [cd, c] = header(46);
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x800, true); c.setUint16(14, 33, true);
    c.setUint32(16, crc, true); c.setUint32(20, bytes.length, true); c.setUint32(24, bytes.length, true); c.setUint16(28, path.length, true); c.setUint32(42, offset, true);
    central.push(cd, path);
    offset += local.length + path.length + bytes.length;
  }
  const directory = concat(central);
  const [end, e] = header(22);
  const count = Object.keys(files).length;
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, count, true); e.setUint16(10, count, true); e.setUint32(12, directory.length, true); e.setUint32(16, offset, true);
  return concat([...locals, directory, end]);
}
export function createWriterDocx(draft: WriterDraft): Blob {
  return new Blob([createStoredZip(docxFiles(draft))], { type: DOCX_TYPE });
}
