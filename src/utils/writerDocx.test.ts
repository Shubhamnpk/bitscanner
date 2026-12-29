import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { newWriterDraft } from '../types/writer';
import { createStoredZip, createWriterDocx } from './writerDocx';
import { blocksToHtml } from './writerContent';
import { parseWriterBackup, serializeWriterBackup } from './writerDrafts';

function unzipStored(bytes: Uint8Array): Map<string, string> {
  const out = new Map<string, string>();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  let at = 0;
  while (view.getUint32(at, true) === 0x04034b50) {
    assert.equal(view.getUint16(at + 8, true), 0);
    const size = view.getUint32(at + 18, true);
    const pathLen = view.getUint16(at + 26, true);
    const extra = view.getUint16(at + 28, true);
    const path = decoder.decode(bytes.subarray(at + 30, at + 30 + pathLen));
    const start = at + 30 + pathLen + extra;
    out.set(path, decoder.decode(bytes.subarray(start, start + size)));
    at = start + size;
  }
  assert.equal(view.getUint32(at, true), 0x02014b50);
  assert.equal(view.getUint32(bytes.length - 22, true), 0x06054b50);
  return out;
}

describe('Writer', () => {
  test('writes UTF-8 stored ZIP files with a central directory', () => {
    const zip = createStoredZip({ 'test.xml': '<text>नेपाल & English</text>' });
    assert.equal(unzipStored(zip).get('test.xml'), '<text>नेपाल & English</text>');
  });
  test('exports a real OOXML package with title, styles, lists, tables, and Unicode', async () => {
    const draft = { ...newWriterDraft('test', 1), title: 'नेपाल & English', blocks: [
      { kind: 'paragraph' as const, heading: 1 as const, runs: [{ text: 'नमस्ते <World>', bold: true, italic: true, underline: true }] },
      { kind: 'list' as const, ordered: true, items: [[{ text: 'One' }], [{ text: 'Two' }]] },
      { kind: 'table' as const, rows: [[[{ text: 'तालिका' }], [{ text: 'Data' }]]] },
    ] };
    const docx = createWriterDocx(draft);
    assert.equal(docx.type, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    const files = unzipStored(new Uint8Array(await docx.arrayBuffer()));
    for (const path of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml', 'word/numbering.xml']) assert.equal(files.has(path), true);
    const xml = files.get('word/document.xml')!;
    assert.ok(xml.includes('नेपाल &amp; English'));
    assert.ok(xml.includes('नमस्ते &lt;World&gt;'));
    assert.ok(xml.includes('<w:b/><w:bCs/>'));
    assert.ok(xml.includes('<w:pStyle w:val="Heading1"/>'));
    assert.ok(xml.includes('<w:numId w:val="1"/>'));
    assert.ok(xml.includes('<w:tbl>'));
    assert.ok(files.get('word/numbering.xml')!.includes('w:numFmt w:val="decimal"'));
  });
  test('does not create HTML from user text; backup import creates a distinct id', () => {
    const draft = { ...newWriterDraft('keep-me', 1), title: 'Draft', blocks: [{ kind: 'paragraph' as const, runs: [{ text: '<img src=x onerror=bad()>' }] }] };
    assert.equal(blocksToHtml(draft.blocks), '<p>&lt;img src=x onerror=bad()&gt;</p>');
    const imported = parseWriterBackup(serializeWriterBackup(draft));
    assert.notEqual(imported.id, draft.id);
    assert.equal(imported.title, draft.title);
    assert.equal(imported.blocks[0].kind, 'paragraph');
    assert.throws(() => parseWriterBackup('{"documents":[]}'));
  });
});

test('palette colors survive backup and OOXML while unsafe colors are discarded', async () => {
  const draft = {...newWriterDraft('palette', 1), blocks: [{kind: 'paragraph' as const, runs: [
    {text: 'नेपाल', color: '#1d4ed8', highlight: '#fef08a'},
    {text: 'unsafe', color: 'red; background:url(bad)', highlight: '#000000'},
  ]}]};
  const copied = parseWriterBackup(serializeWriterBackup(draft));
  assert.equal(blocksToHtml(copied.blocks), '<p><span style="color:#1d4ed8;background-color:#fef08a">नेपाल</span>unsafe</p>');
  const xml = unzipStored(new Uint8Array(await createWriterDocx(copied).arrayBuffer())).get('word/document.xml')!;
  assert.ok(xml.includes('<w:color w:val="1D4ED8"/>'));
  assert.ok(xml.includes('w:fill="FEF08A"'));
  assert.ok(!xml.includes('url(bad)'));
});
