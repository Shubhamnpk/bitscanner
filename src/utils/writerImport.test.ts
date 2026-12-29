import test from 'node:test';
import assert from 'node:assert/strict';
import { createStoredZip } from './writerDocx';
import { readDocxParts, importWriterText } from './writerImport';

test('reads selected stored ZIP entries with Unicode and integrity checks', async () => {
  const zip = createStoredZip({ 'word/document.xml': '<doc>नेपाल and English</doc>', 'other.xml': '<other/>' });
  const files = await readDocxParts(zip, ['word/document.xml', 'missing.xml']);
  assert.deepEqual([...files], [['word/document.xml', '<doc>नेपाल and English</doc>']]);
  const damaged = zip.slice();
  damaged[30 + 'word/document.xml'.length] ^= 1;
  await assert.rejects(readDocxParts(damaged, ['word/document.xml']), /integrity/);
});
test('rejects invalid and encrypted ZIP archives', async () => {
  await assert.rejects(readDocxParts(new Uint8Array([1, 2]), ['word/document.xml']), /Invalid/);
  const zip = createStoredZip({ 'word/document.xml': '<doc/>' });
  const view = new DataView(zip.buffer);
  const central = view.getUint32(zip.length - 22 + 16, true);
  view.setUint16(central + 8, 0x801, true);
  await assert.rejects(readDocxParts(zip, ['word/document.xml']), /Encrypted/);
});
test('TXT import preserves Unicode, line endings, and blank lines, and rejects binary', () => {
  const imported = importWriterText(new TextEncoder().encode('नेपाल\r\n\r\nEnglish\n'), 'Meeting notes.txt');
  assert.equal(imported.draft.title, 'Meeting notes');
  assert.equal(imported.draft.blocks.length, 4);
  assert.deepEqual(imported.draft.blocks[0], { kind: 'paragraph', runs: [{ text: 'नेपाल' }] });
  assert.deepEqual(imported.draft.blocks[1], { kind: 'paragraph', runs: [] });
  assert.throws(() => importWriterText(new Uint8Array([0, 1, 2]), 'bad.txt'), /plain-text/);
});
