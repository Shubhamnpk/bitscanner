/** Writer drafts are intentionally separate from captured ScanDocuments. */
export interface WriterRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color?: string;
  highlight?: string;
}
export type WriterBlock =
  | { kind: 'paragraph'; runs: WriterRun[]; heading?: 1 | 2 | 3 }
  | { kind: 'list'; ordered: boolean; items: WriterRun[][] }
  | { kind: 'table'; rows: WriterRun[][][] };

export interface WriterDraft {
  version: 1;
  id: string;
  title: string;
  blocks: WriterBlock[];
  createdAt: number;
  updatedAt: number;
}

export function newWriterDraft(id: string = crypto.randomUUID(), now = Date.now()): WriterDraft {
  return { version: 1, id, title: 'Untitled document', blocks: [], createdAt: now, updatedAt: now };
}
