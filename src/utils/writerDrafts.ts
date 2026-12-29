import { newWriterDraft, type WriterBlock, type WriterDraft, type WriterRun } from '../types/writer';

import { safeWriterColor } from './writerColors';

const DB_NAME = 'bitscanner_writer_db';
const STORE = 'drafts';
const MAX_BACKUP_SIZE = 5_000_000;
const MAX_RUN_TEXT = 250_000;

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error : new Error(fallback);
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) return reject(new Error('Local document storage is unavailable.'));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onblocked = () => reject(new Error('Another tab is blocking document storage. Close it and retry.'));
    req.onerror = () => reject(req.error ?? new Error('Could not open document storage.'));
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

async function transact<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = operation(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error ?? new Error('The local storage transaction was interrupted.'));
      tx.onerror = () => reject(tx.error ?? new Error('Could not save or read the document.'));
      req.onerror = () => reject(req.error ?? new Error('Could not access the document.'));
    });
  } catch (error) {
    throw errorMessage(error, 'Document storage failed.');
  } finally {
    db.close();
  }
}

export async function listWriterDrafts(): Promise<WriterDraft[]> {
  const all = await transact<WriterDraft[]>('readonly', (store) => store.getAll());
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveWriterDraft(draft: WriterDraft): Promise<void> {
  await transact<IDBValidKey>('readwrite', (store) => store.put(draft));
}

export async function deleteWriterDraft(id: string): Promise<void> {
  await transact<undefined>('readwrite', (store) => store.delete(id));
}

/** Writer-specific backup format. Import always creates a new draft, never overwrites. */
export function serializeWriterBackup(draft: WriterDraft): string {
  return JSON.stringify({ format: 'bitscanner-writer-draft', version: 1, draft }, null, 2);
}
function readRuns(value: unknown): WriterRun[] {
  if (!Array.isArray(value) || value.length > 20000) throw new Error('Invalid document text.');
  return value.map((run) => {
    if (!run || typeof run !== 'object' || typeof run.text !== 'string' || run.text.length > MAX_RUN_TEXT) throw new Error('Invalid document text.');
    return { text: run.text, bold: run.bold === true, italic: run.italic === true, underline: run.underline === true, color: safeWriterColor(run.color, 'color'), highlight: safeWriterColor(run.highlight, 'highlight') };
  });
}
function readBlocks(value: unknown): WriterBlock[] {
  if (!Array.isArray(value) || value.length > 20000) throw new Error('Invalid document blocks.');
  return value.map((block) => {
    if (!block || typeof block !== 'object') throw new Error('Invalid document block.');
    if (block.kind === 'paragraph') return { kind: 'paragraph', heading: [1, 2, 3].includes(block.heading) ? block.heading : undefined, runs: readRuns(block.runs) };
    if (block.kind === 'list' && Array.isArray(block.items) && block.items.length <= 1000) return { kind: 'list', ordered: block.ordered === true, items: block.items.map(readRuns) };
    if (block.kind === 'table' && Array.isArray(block.rows) && block.rows.length > 0 && block.rows.length <= 200) {
      const columnCount = Array.isArray(block.rows[0]) ? block.rows[0].length : 0;
      if (columnCount > 0 && columnCount <= 20 && block.rows.every((row: unknown) => Array.isArray(row) && row.length === columnCount)) {
        return { kind: 'table', rows: block.rows.map((row: unknown[]) => row.map(readRuns)) };
      }
    }
    throw new Error('Unsupported document block in backup.');
  });
}
export function parseWriterBackup(text: string): WriterDraft {
  if (text.length > MAX_BACKUP_SIZE) throw new Error('Writer backup is too large.');
  const payload = JSON.parse(text);
  if (payload?.format !== 'bitscanner-writer-draft' || payload.version !== 1 || payload.draft?.version !== 1 || typeof payload.draft.title !== 'string') {
    throw new Error('Choose a writer JSON backup, not a scan workspace backup.');
  }
  const draft = newWriterDraft();
  return { ...draft, title: payload.draft.title.slice(0, 200), blocks: readBlocks(payload.draft.blocks) };
}
