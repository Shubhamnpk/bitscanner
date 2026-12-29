import { newWriterDraft, type WriterDraft, type WriterBlock, type WriterRun } from '../types/writer';
import { safeWriterColor, wordHighlightColor } from './writerColors';
import { crc32 } from './writerDocx';

export const MAX_WRITER_DOCX_BYTES = 20 * 1024 * 1024;
export const MAX_WRITER_TEXT_BYTES = 5 * 1024 * 1024;
const MAX_PART_BYTES = 8 * 1024 * 1024;
const MAX_XML_TOTAL = 12 * 1024 * 1024;
const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const STRICT_WORD = 'http://purl.oclc.org/ooxml/wordprocessingml/main';

export interface WriterImportResult { draft: WriterDraft; warnings: string[] }
interface ZipEntry { flags: number; method: number; crc: number; compressed: number; size: number; offset: number; name: string }

function checked(condition: unknown, message = 'This is not a valid DOCX package.'): asserts condition {
  if (!condition) throw new Error(message);
}

function textDecoder(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le', { fatal: true }).decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be', { fatal: true }).decode(bytes);
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

/** Read only selected OOXML parts, using ZIP's central directory (including data-descriptor archives).
 * No external relationships are fetched. Limits apply before and during decompression.
 */
export async function readDocxParts(data: Uint8Array, wanted: string[]): Promise<Map<string, string>> {
  checked(data.length >= 22 && data.length <= MAX_WRITER_DOCX_BYTES, 'Invalid or oversized DOCX file (limit 20 MB).');
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let end = -1;
  for (let at = data.length - 22; at >= Math.max(0, data.length - 22 - 65535); at--) {
    if (view.getUint32(at, true) === 0x06054b50 && at + 22 + view.getUint16(at + 20, true) === data.length) { end = at; break; }
  }
  checked(end >= 0, 'Not a supported DOCX ZIP. Password-protected Word documents cannot be imported.');
  const count = view.getUint16(end + 10, true), diskCount = view.getUint16(end + 8, true);
  const length = view.getUint32(end + 12, true), start = view.getUint32(end + 16, true);
  checked(view.getUint16(end + 4, true) === 0 && view.getUint16(end + 6, true) === 0 &&
    count === diskCount && count > 0 && count <= 2500 && start + length <= end,
  'Unsupported multi-part, ZIP64, or damaged DOCX.');
  const entries = new Map<string, ZipEntry>();
  let pos = start;
  for (let i = 0; i < count; i++) {
    checked(pos + 46 <= start + length && view.getUint32(pos, true) === 0x02014b50);
    const nameLength = view.getUint16(pos + 28, true), extra = view.getUint16(pos + 30, true), comment = view.getUint16(pos + 32, true);
    const next = pos + 46 + nameLength + extra + comment;
    checked(next <= start + length && nameLength > 0);
    const flags = view.getUint16(pos + 8, true);
    checked(!(flags & 0x41), 'Encrypted or password-protected DOCX files are not supported.');
    const name = new TextDecoder().decode(data.subarray(pos + 46, pos + 46 + nameLength));
    checked(!entries.has(name), 'Invalid DOCX: duplicate ZIP entries.');
    entries.set(name, {
      name, flags, method: view.getUint16(pos + 10, true), crc: view.getUint32(pos + 16, true),
      compressed: view.getUint32(pos + 20, true), size: view.getUint32(pos + 24, true), offset: view.getUint32(pos + 42, true),
    });
    pos = next;
  }
  checked(pos === start + length);
  const parts = new Map<string, string>();
  let total = 0;
  for (const name of wanted) {
    const entry = entries.get(name);
    if (!entry) continue;
    checked(entry.size <= MAX_PART_BYTES && (total += entry.size) <= MAX_XML_TOTAL, 'DOCX text is too large to import safely.');
    const at = entry.offset;
    checked(at + 30 <= start && view.getUint32(at, true) === 0x04034b50 && view.getUint16(at + 6, true) === entry.flags && view.getUint16(at + 8, true) === entry.method);
    const n = view.getUint16(at + 26, true), x = view.getUint16(at + 28, true), body = at + 30 + n + x;
    checked(body <= start && body + entry.compressed <= start);
    checked(new TextDecoder().decode(data.subarray(at + 30, at + 30 + n)) === entry.name);
    const compressed = data.slice(body, body + entry.compressed);
    let bytes: Uint8Array;
    if (entry.method === 0) bytes = compressed;
    else if (entry.method === 8) {
      checked(typeof DecompressionStream !== 'undefined', 'This browser cannot read compressed Word documents.');
      let stream: DecompressionStream;
      try { stream = new DecompressionStream('deflate-raw'); }
      catch { throw new Error('This browser cannot read compressed Word documents. Open BitScanner in a recent browser.'); }
      const reader = new Blob([compressed]).stream().pipeThrough(stream).getReader();
      const chunks: Uint8Array[] = [];
      let actual = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          actual += value.length;
          checked(actual <= entry.size && actual <= MAX_PART_BYTES, 'DOCX decompression exceeded safe limits.');
          chunks.push(value);
        }
      } catch (error) {
        await reader.cancel().catch(() => undefined);
        throw error;
      } finally { reader.releaseLock(); }
      bytes = new Uint8Array(actual);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    } else throw new Error('Unsupported ZIP compression in this Word document.');
    checked(bytes.length === entry.size && crc32(bytes) === entry.crc, 'DOCX data is damaged (ZIP integrity check failed).');
    parts.set(name, textDecoder(bytes));
  }
  return parts;
}

function parseXml(xml: string): XMLDocument {
  checked(!/<!\s*(DOCTYPE|ENTITY)\b/i.test(xml), 'DOCX contains unsupported XML declarations.');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  checked(!doc.getElementsByTagName('parsererror').length, 'DOCX contains invalid XML.');
  return doc;
}
function isWord(el: Element) { return el.namespaceURI === WORD || el.namespaceURI === STRICT_WORD; }
function wChildren(el: Element | undefined, name?: string): Element[] {
  return el ? Array.from(el.children).filter(child => isWord(child) && (!name || child.localName === name)) : [];
}
function kid(el: Element | undefined, name: string): Element | undefined { return wChildren(el, name)[0]; }
function attr(el: Element | undefined, name: string): string {
  return el?.getAttributeNS(WORD, name) ?? el?.getAttributeNS(STRICT_WORD, name) ?? '';
}
function mark(el: Element | undefined): boolean {
  return !!el && !['false', '0', 'off', 'none'].includes(attr(el, 'val').toLowerCase());
}
function val(el: Element | undefined, name: string) { return attr(kid(el, name), 'val'); }

type ParagraphInfo = { runs: WriterRun[]; heading?: 1 | 2 | 3; title?: boolean; list?: { ordered: boolean; key: string } };
const FILES = ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml', 'word/numbering.xml'];
const displayTitle = (filename: string) => filename.replace(/\.[^.]+$/, '').slice(0, 200).trim() || 'Imported document';
const textOf = (runs: WriterRun[]) => runs.map(run => run.text).join('');

export async function importWriterDocx(bytes: Uint8Array, filename: string): Promise<WriterImportResult> {
  const parts = await readDocxParts(bytes, FILES);
  const types = parts.get('[Content_Types].xml'), relationships = parts.get('_rels/.rels'), documentXml = parts.get('word/document.xml');
  checked(types && relationships && documentXml, 'This is not a standard Word .docx file.');
  const typesDoc = parseXml(types);
  checked(Array.from(typesDoc.documentElement.children).some(el => el.localName === 'Override' &&
    el.getAttribute('PartName') === '/word/document.xml' && el.getAttribute('ContentType') === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'),
    'Only standard .docx Word documents are supported (not templates or macro-enabled documents).');
  const relDoc = parseXml(relationships);
  checked(Array.from(relDoc.documentElement.children).some(el => el.localName === 'Relationship' &&
    el.getAttribute('Type')?.endsWith('/officeDocument') && ['word/document.xml', '/word/document.xml'].includes(el.getAttribute('Target') || '') &&
    el.getAttribute('TargetMode') !== 'External'), 'Unsupported Word document package structure.');

  const warnings = new Set<string>();
  // Visible disclaimer always accompanies an imported Word copy; some layout
  // information (run/page styles) simply isn't part of the writer data model.
  warnings.add('Imported an editable copy. Page layout, fonts, images and advanced Word formatting are not preserved; keep your original file.');
  const styles = new Map<string, Element>();
  const styleXml = parts.get('word/styles.xml');
  if (styleXml) for (const style of wChildren(parseXml(styleXml).documentElement, 'style')) styles.set(attr(style, 'styleId'), style);
  const nums = new Map<string, Element>(), abstracts = new Map<string, Element>();
  const numbering = parts.get('word/numbering.xml');
  if (numbering) for (const el of wChildren(parseXml(numbering).documentElement)) {
    if (el.localName === 'num') nums.set(attr(el, 'numId'), el);
    else if (el.localName === 'abstractNum') abstracts.set(attr(el, 'abstractNumId'), el);
  }
  function paraStyle(p: Element): Element | undefined {
    return styles.get(val(kid(p, 'pPr'), 'pStyle'));
  }
  function classifyHeading(p: Element): { heading?: 1 | 2 | 3; title?: boolean } {
    const id = val(kid(p, 'pPr'), 'pStyle');
    const name = val(paraStyle(p), 'name');
    const norm = (id + ' ' + name).toLowerCase();
    if (/\btitle\b/.test(norm) || id.toLowerCase() === 'title') return { title: true };
    const heading = norm.match(/heading\s*[-_]?([1-9])/i);
    if (heading) {
      if (Number(heading[1]) > 3) warnings.add('Heading levels above 3 were simplified.');
      return { heading: Math.min(3, Number(heading[1])) as 1 | 2 | 3 };
    }
    const outline = val(kid(p, 'pPr'), 'outlineLvl') || val(kid(paraStyle(p), 'pPr'), 'outlineLvl');
    if (/^[0-8]$/.test(outline)) return { heading: Math.min(3, Number(outline) + 1) as 1 | 2 | 3 };
    return {};
  }
  function listInfo(p: Element): ParagraphInfo['list'] {
    const direct = kid(kid(p, 'pPr'), 'numPr');
    const fromStyle = kid(kid(paraStyle(p), 'pPr'), 'numPr');
    const numId = val(direct, 'numId') || val(fromStyle, 'numId');
    const ilvl = val(direct, 'ilvl') || val(fromStyle, 'ilvl') || '0';
    if (numId === '0') return undefined;
    if (numId) {
      if (ilvl !== '0') warnings.add('Nested lists were flattened.');
      const num = nums.get(numId);
      const abstract = abstracts.get(val(num, 'abstractNumId'));
      const level = wChildren(abstract, 'lvl').find(el => attr(el, 'ilvl') === ilvl);
      const override = wChildren(num, 'lvlOverride').find(el => attr(el, 'ilvl') === ilvl);
      const fmt = val(kid(override, 'lvl') || level, 'numFmt');
      if (fmt && !['bullet', 'decimal'].includes(fmt)) warnings.add('Custom list numbering was simplified.');
      if (Number(val(override, 'startOverride') || val(level, 'start') || '1') !== 1) warnings.add('Custom list starting numbers were reset.');
      return { ordered: fmt !== 'bullet', key: numId };
    }
    const styleName = val(kid(p, 'pPr'), 'pStyle') + ' ' + val(paraStyle(p), 'name');
    if (/list\s*bullet/i.test(styleName)) return { ordered: false, key: styleName };
    if (/list\s*number/i.test(styleName)) return { ordered: true, key: styleName };
    return undefined;
  }
  function readRuns(p: Element): WriterRun[] {
    const output: WriterRun[] = [];
    function visit(el: Element) {
      if (!isWord(el)) return;
      if (['del', 'moveFrom', 'pPr', 'drawing', 'object', 'pict', 'fldChar', 'instrText'].includes(el.localName)) return;
      if (el.localName === 'r') {
        const pr = kid(el, 'rPr');
        const characterStyle = styles.get(val(pr, 'rStyle'));
        const stylePr = kid(characterStyle, 'rPr');
        const pick = (name: string, complex?: string) => kid(pr, name) || (complex ? kid(pr, complex) : undefined) || kid(stylePr, name) || (complex ? kid(stylePr, complex) : undefined);
        let content = '';
        for (const part of wChildren(el)) {
          if (part.localName === 't') content += part.textContent || '';
          else if (part.localName === 'tab') content += '\t';
          else if (part.localName === 'br' || part.localName === 'cr') content += '\n';
          else if (part.localName === 'noBreakHyphen') content += '\u2011';
        }
        checked(content.length <= 250_000 && output.length <= 20000, 'This document contains a text span too large to import.');
        if (content) {
          const rawColor = attr(pick('color'), 'val');
          const rawShading = attr(pick('shd'), 'fill');
          const rawHighlight = attr(pick('highlight'), 'val');
          const color = safeWriterColor(rawColor, 'color');
          const highlight = rawHighlight && rawHighlight !== 'none' ? wordHighlightColor(rawHighlight) : safeWriterColor(rawShading, 'highlight');
          if ((rawColor && !['auto', '222222', '000000', '17212F'].includes(rawColor) && !color) || (rawShading && !['auto', 'FFFFFF'].includes(rawShading) && !highlight) || (rawHighlight && rawHighlight !== 'none' && !highlight)) warnings.add('Some Word colors or highlighting outside the Writer palette were reset.');
          output.push({ text: content, bold: mark(pick('b', 'bCs')), italic: mark(pick('i', 'iCs')), underline: mark(pick('u')), color, highlight });
        }
      } else for (const child of wChildren(el)) visit(child);
    }
    for (const child of wChildren(p)) visit(child);
    return output;
  }
  function readParagraph(p: Element): ParagraphInfo { return { ...classifyHeading(p), runs: readRuns(p), list: listInfo(p) }; }

  const doc = parseXml(documentXml);
  const root = doc.documentElement, body = kid(root, 'body');
  checked(isWord(root) && root.localName === 'document' && body, 'DOCX contains no supported Word document body.');
  const advanced = new Set(['drawing', 'pict', 'object', 'footnoteReference', 'endnoteReference', 'commentReference', 'ins', 'del', 'moveFrom', 'moveTo', 'fldChar', 'hyperlink', 'sdt', 'altChunk', 'vMerge', 'gridSpan', 'txbxContent']);
  if (Array.from(root.getElementsByTagName('*')).some(el => isWord(el) && advanced.has(el.localName))) warnings.add('Links, revisions, images, notes, embedded objects or merged cells were simplified or omitted.');
  const blocks: WriterBlock[] = [];
  let title = displayTitle(filename);
  let priorList = '';
  let first = true;
  function addParagraph(el: Element) {
    const p = readParagraph(el);
    if (first && p.title && textOf(p.runs).trim()) {
      const full = textOf(p.runs).trim();
      title = full.slice(0, 200);
      if (full.length > 200) blocks.push({ kind: 'paragraph', runs: [{ text: full.slice(200) }] });
      first = false;
      return;
    }
    first = false;
    const tail = blocks.at(-1);
    if (p.list) {
      if (tail?.kind === 'list' && tail.ordered === p.list.ordered && priorList === p.list.key) {
        checked(tail.items.length < 1000, 'An imported list exceeds 1,000 items.');
        tail.items.push(p.runs);
      }
      else blocks.push({ kind: 'list', ordered: p.list.ordered, items: [p.runs] });
      priorList = p.list.key;
    } else {
      blocks.push({ kind: 'paragraph', runs: p.runs, heading: p.heading || (p.title ? 1 : undefined) });
      priorList = '';
    }
  }
  function addTable(el: Element) {
    first = false;
    priorList = '';
    const rows = wChildren(el, 'tr').map(row => wChildren(row, 'tc').map(cell => {
      const runs: WriterRun[] = [];
      const paragraphs = wChildren(cell, 'p');
      for (const [i, p] of paragraphs.entries()) {
        if (i) runs.push({ text: '\n' });
        runs.push(...readRuns(p));
      }
      if (wChildren(cell, 'tbl').length) warnings.add('Nested tables were omitted.');
      return runs;
    }));
    const width = Math.max(0, ...rows.map(row => row.length));
    if (!rows.length || !width) return;
    checked(rows.length <= 200 && width <= 20, 'A table exceeds the writer import limit (200 rows × 20 columns).');
    if (rows.some(row => row.length !== width)) {
      warnings.add('Irregular table rows were padded with empty cells.');
      for (const row of rows) while (row.length < width) row.push([]);
    }
    blocks.push({ kind: 'table', rows });
  }
  for (const child of wChildren(body)) {
    if (child.localName === 'p') addParagraph(child);
    else if (child.localName === 'tbl') addTable(child);
    else if (child.localName !== 'sectPr') warnings.add('Some unsupported document sections were omitted.');
    checked(blocks.length <= 20000, 'This document contains too many blocks.');
  }
  checked(blocks.length > 0 || title !== displayTitle(filename), 'No supported editable text was found in this Word document.');
  return { draft: { ...newWriterDraft(), title, blocks }, warnings: Array.from(warnings) };
}

export function importWriterText(bytes: Uint8Array, filename: string): WriterImportResult {
  checked(bytes.length <= MAX_WRITER_TEXT_BYTES, 'Text import is limited to 5 MB.');
  let text: string;
  try { text = textDecoder(bytes); }
  catch { throw new Error('This text file is not valid UTF-8 or BOM-marked UTF-16.'); }
  checked(!/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(text), 'This does not look like a plain-text file.');
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  checked(lines.length <= 20000 && lines.every(line => line.length <= 250_000), 'This text file has too many lines or a very long line.');
  return { draft: { ...newWriterDraft(), title: displayTitle(filename), blocks: lines.map(line => ({ kind: 'paragraph', runs: line ? [{ text: line }] : [] })) }, warnings: [] };
}
