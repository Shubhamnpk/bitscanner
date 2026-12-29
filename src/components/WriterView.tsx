import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, Bold, Highlighter, Baseline, Check, ChevronDown, Download, FilePlus2, FileText, FolderOpen, Italic, List, ListOrdered, LoaderCircle, Printer, ShieldCheck, Table2, Trash2, Underline, Upload } from 'lucide-react';
import { newWriterDraft, type WriterDraft } from '../types/writer';
import { listWriterDrafts, saveWriterDraft, deleteWriterDraft, serializeWriterBackup, parseWriterBackup } from '../utils/writerDrafts';
import { blocksFromEditor, blocksToHtml } from '../utils/writerContent';
import { createWriterDocx } from '../utils/writerDocx';
import { importWriterDocx, importWriterText, MAX_WRITER_DOCX_BYTES, MAX_WRITER_TEXT_BYTES } from '../utils/writerImport';
import { TEXT_COLORS, HIGHLIGHT_COLORS, type ColorKind } from '../utils/writerColors';
import './writer.css';

const button = 'inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg border border-line bg-surface px-3 text-xs font-semibold text-ink hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-accent cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const primary = 'inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg bg-accent px-3 text-xs font-bold text-white hover:bg-accent-strong focus-visible:outline-2 focus-visible:outline-accent cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const titleOf = (draft: WriterDraft) => draft.title.trim() || 'Untitled document';
const safeName = (title: string) => (title.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 100) || 'Untitled document');
const messageOf = (e: unknown) => e instanceof Error ? e.message : 'Local storage is unavailable.';

function download(blob: Blob, file: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

interface Props { onExit: () => void; initialFile?: File | null; onInitialFileHandled?: () => void }

export function WriterView({ onExit, initialFile, onInitialFileHandled }: Props) {
  const [drafts, setDrafts] = useState<WriterDraft[]>([]);
  const [draft, setDraft] = useState<WriterDraft | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState<'saved' | 'pending' | 'saving' | 'failed'>('saved');
  const [formatState, setFormatState] = useState({ block: 'p', bold: false, italic: false, underline: false, insertUnorderedList: false, insertOrderedList: false });
  const [palette, setPalette] = useState<ColorKind | null>(null);
  const [hasSelection, setHasSelection] = useState(false);
  const paletteRef = useRef<HTMLDivElement | null>(null);
  const paletteButtonRefs = useRef<Partial<Record<ColorKind, HTMLButtonElement | null>>>({});
  const [deleteTarget, setDeleteTarget] = useState<WriterDraft | null>(null);
  const editorRef = useRef<HTMLDivElement | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);
  const documentImportRef = useRef<HTMLInputElement | null>(null);
  const handledInitial = useRef<File | null>(null);
  const current = useRef<WriterDraft | null>(null);
  const selection = useRef<Range | null>(null);
  const dirty = useRef(false);
  const sequence = useRef(0);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  const draftId = draft?.id;

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try { setDrafts(await listWriterDrafts()); }
    catch (e) { setError('Could not load your written documents. ' + messageOf(e)); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    return () => { mounted.current = false; if (timer.current) clearTimeout(timer.current); };
  }, [refresh]);

  // Warn when a user closes or reloads during a pending or failed local save.
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (dirty.current) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, []);

  useLayoutEffect(() => {
    const initial = current.current;
    if (editorRef.current && initial && initial.id === draftId) {
      // Only on open/new. Never replace the live editable DOM on each keystroke.
      editorRef.current.innerHTML = blocksToHtml(initial.blocks);
      selection.current = null;
      setHasSelection(false);
      setPalette(null);
      setFormatState({ block: 'p', bold: false, italic: false, underline: false, insertUnorderedList: false, insertOrderedList: false });
      document.execCommand('defaultParagraphSeparator', false, 'p');
    }
  }, [draftId]);

  useEffect(() => {
    const recordSelection = () => {
      const sel = window.getSelection();
      const editor = editorRef.current;
      if (editor && sel?.rangeCount && editor.contains(sel.anchorNode) && editor.contains(sel.focusNode)) {
        selection.current = sel.getRangeAt(0).cloneRange();
        setHasSelection(!sel.isCollapsed);
        const block = document.queryCommandValue('formatBlock').toLowerCase().replace(/[<>]/g, '');
        setFormatState({
          block: ['h1', 'h2', 'h3'].includes(block) ? block : 'p',
          bold: document.queryCommandState('bold'),
          italic: document.queryCommandState('italic'),
          underline: document.queryCommandState('underline'),
          insertUnorderedList: document.queryCommandState('insertUnorderedList'),
          insertOrderedList: document.queryCommandState('insertOrderedList'),
        });
      }
    };
    document.addEventListener('selectionchange', recordSelection);
    return () => document.removeEventListener('selectionchange', recordSelection);
  }, []);

  useEffect(() => {
    if (!palette) return;
    const close = (event: PointerEvent) => { if (!paletteRef.current?.contains(event.target as Node)) setPalette(null); };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); setPalette(null); paletteButtonRefs.current[palette]?.focus(); }
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', escape); };
  }, [palette]);

  const flush = useCallback(async (): Promise<boolean> => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const snapshot = current.current;
    if (!snapshot) return true;
    const ownSequence = ++sequence.current;
    setStatus('saving');
    const saving = queue.current.catch(() => undefined).then(() => saveWriterDraft(snapshot));
    queue.current = saving;
    try {
      await saving;
      if (sequence.current === ownSequence && current.current?.id === snapshot.id) {
        dirty.current = false;
        if (mounted.current) { setStatus('saved'); setError(''); }
      }
      return true;
    } catch (e) {
      if (sequence.current === ownSequence) {
        dirty.current = true;
        if (mounted.current) {
          setStatus('failed');
          setError('Changes are not saved on this device. ' + messageOf(e) + ' Retry or download a writer backup before leaving.');
        }
      }
      return false;
    }
  }, []);

  function change(updated: WriterDraft) {
    current.current = updated;
    setDraft(updated);
    dirty.current = true;
    ++sequence.current; // A previously queued save must not claim these newer edits.
    setStatus('pending');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void flush(); }, 350);
  }
  function readEditor() {
    const editor = editorRef.current;
    if (editor && current.current) change({ ...current.current, blocks: blocksFromEditor(editor), updatedAt: Date.now() });
  }
  function openDraft(value: WriterDraft) {
    current.current = value;
    dirty.current = false;
    setDraft(value);
    setStatus('saved');
    setNotice('');
    setError('');
  }
  async function create(value = newWriterDraft()) {
    if (busy) return;
    setBusy(true);
    try { await saveWriterDraft(value); openDraft(value); }
    catch (e) { setError('Could not create a local document. ' + messageOf(e)); }
    finally { setBusy(false); }
  }
  async function closeEditor() {
    if (busy) return;
    setBusy(true);
    let saved = await flush();
    while (saved && dirty.current) saved = await flush();
    setBusy(false);
    if (!saved) return;
    current.current = null;
    setDraft(null);
    setNotice('');
    await refresh();
  }
  async function remove() {
    if (!deleteTarget || busy) return;
    setBusy(true);
    try {
      await deleteWriterDraft(deleteTarget.id);
      setDeleteTarget(null);
      await refresh();
      setNotice('Document deleted.');
    } catch (e) { setError('Could not delete the document. ' + messageOf(e)); }
    finally { setBusy(false); }
  }
  async function importDraft(file: File | undefined) {
    if (!file || busy) return;
    try {
      if (file.size > 5_000_000) throw new Error('Writer backup is too large.');
      await create(parseWriterBackup(await file.text()));
    } catch (e) { setError(messageOf(e)); }
    finally { if (importRef.current) importRef.current.value = ''; }
  }
  async function importDocument(file: File | undefined) {
    if (!file || busy) return;
    setBusy(true);
    setError('');
    try {
      const extension = file.name.split('.').pop()?.toLowerCase();
      if (extension !== 'docx' && extension !== 'txt') throw new Error('Choose a .docx Word document or a .txt text file.');
      const limit = extension === 'docx' ? MAX_WRITER_DOCX_BYTES : MAX_WRITER_TEXT_BYTES;
      if (file.size > limit) throw new Error(extension === 'docx' ? 'DOCX import is limited to 20 MB.' : 'Text import is limited to 5 MB.');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const imported = extension === 'docx' ? await importWriterDocx(bytes, file.name) : importWriterText(bytes, file.name);
      await saveWriterDraft(imported.draft);
      openDraft(imported.draft);
      setNotice(imported.warnings.join(' ') || 'Imported an editable copy. Your original file is unchanged.');
    } catch (error) {
      setError('Could not import this document. ' + messageOf(error));
    } finally {
      setBusy(false);
      if (documentImportRef.current) documentImportRef.current.value = '';
    }
  }
  useEffect(() => {
    if (!initialFile || handledInitial.current === initialFile) return;
    handledInitial.current = initialFile;
    void importDocument(initialFile);
    onInitialFileHandled?.();
    // Only a newly supplied File triggers import.
  }, [initialFile]);

  function restoreSelection() {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    const sel = window.getSelection();
    if (selection.current && editor.contains(selection.current.commonAncestorContainer)) {
      sel?.removeAllRanges();
      sel?.addRange(selection.current);
    } else if (!editor.contains(sel?.anchorNode || null)) {
      const range = document.createRange();
      range.selectNodeContents(editor);
      range.collapse(false);
      sel?.removeAllRanges();
      sel?.addRange(range);
    }
  }
  function format(command: string, value?: string) {
    restoreSelection();
    if (!document.execCommand(command, false, value)) setNotice('Formatting is not available in this browser or selection.');
    else { setNotice(''); readEditor(); }
  }
  function applyColor(kind: ColorKind, value: string) {
    if (!selection.current || selection.current.collapsed) {
      setPalette(null);
      setNotice('Select text in the document before applying a color.');
      return;
    }
    restoreSelection();
    document.execCommand('styleWithCSS', false, 'true');
    const applied = document.execCommand(kind === 'color' ? 'foreColor' : 'hiliteColor', false, value);
    document.execCommand('styleWithCSS', false, 'false');
    setPalette(null);
    if (applied) { setNotice(''); readEditor(); }
    else setNotice('This browser could not apply the selected color.');
  }
  function insertTable() {
    const editor = editorRef.current;
    if (!editor) return;
    const anchor = selection.current?.startContainer;
    if (anchor && (anchor instanceof Element ? anchor : anchor.parentElement)?.closest('table')) {
      setNotice('Place the cursor outside the table to insert another.');
      return;
    }
    // Insert as a top-level block. Chromium's insertHTML can otherwise
    // collapse a table inside a list/paragraph into an invisible empty node.
    let block: Node | null | undefined = anchor;
    while (block && block.parentNode !== editor && block !== editor) block = block.parentNode;
    const table = document.createElement('table');
    const tbody = table.createTBody();
    for (let y = 0; y < 2; y++) {
      const row = tbody.insertRow();
      for (let x = 0; x < 2; x++) {
        const cell = row.insertCell();
        if (y === 0) cell.textContent = 'Heading ' + (x + 1);
        else cell.appendChild(document.createElement('br'));
      }
    }
    const paragraph = document.createElement('p');
    paragraph.appendChild(document.createElement('br'));
    const after = block && block !== editor ? block.nextSibling : null;
    editor.insertBefore(table, after);
    editor.insertBefore(paragraph, table.nextSibling);
    editor.focus();
    const range = document.createRange();
    range.selectNodeContents(table.rows[0].cells[0]);
    range.collapse(false);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    selection.current = range.cloneRange();
    setNotice('');
    readEditor();
  }
  const tools = [
    { name: 'Bold', shortcut: 'Ctrl+B / ⌘B', icon: Bold, command: 'bold' as const },
    { name: 'Italic', shortcut: 'Ctrl+I / ⌘I', icon: Italic, command: 'italic' as const },
    { name: 'Underline', shortcut: 'Ctrl+U / ⌘U', icon: Underline, command: 'underline' as const },
    { name: 'Bulleted list', shortcut: '', icon: List, command: 'insertUnorderedList' as const },
    { name: 'Numbered list', shortcut: '', icon: ListOrdered, command: 'insertOrderedList' as const },
  ];
  const renderFormatTool = ({ name, shortcut, icon: Icon, command }: typeof tools[number]) => (
    <button type="button" key={name} aria-label={name} aria-pressed={formatState[command]}
      title={shortcut ? name + ' (' + shortcut + ')' : name} onMouseDown={e => e.preventDefault()}
      onClick={() => format(command)} className={'writer-tool-button ' + (formatState[command] ? 'writer-tool-active' : '')}>
      <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
    </button>
  );
  const printHtml = draft ? blocksToHtml(draft.blocks) : '';
  const wordCount = draft?.blocks.flatMap(block => block.kind === 'paragraph' ? [block.runs] : block.kind === 'list' ? block.items : block.rows.flat())
    .map(runs => runs.map(run => run.text).join('')).join(' ').trim().split(/\s+/).filter(Boolean).length || 0;
  return (
    <section className="writer-view mx-auto flex min-h-[100dvh] w-full flex-col">
      <header className={'writer-screen writer-header sticky top-0 z-20 border-b border-line bg-surface pt-safe ' + (draft ? 'writer-header-editing' : '')}>
        <div className="writer-title-row">
          <div className="writer-heading-group">
            <button type="button" title={draft ? 'All written documents' : 'Back to scans'} aria-label={draft ? 'Back to written documents' : 'Back to scans'}
              onClick={() => draft ? void closeEditor() : onExit()} disabled={busy} className="writer-back-button">
              {draft ? <FolderOpen className="h-5 w-5" aria-hidden="true" /> : <ArrowLeft className="h-5 w-5" aria-hidden="true" />}
            </button>
            <div className="writer-title-group">
              {draft ? <>
                <div className="flex min-w-0 items-center gap-2">
                  <FileText className="hidden h-4 w-4 shrink-0 text-accent-strong sm:block" aria-hidden="true" />
                  <label htmlFor="writer-title" className="sr-only">Document title</label>
                  <input id="writer-title" aria-label="Document title" title="Rename document" disabled={busy} value={draft.title} maxLength={200}
                    onChange={e => change({ ...current.current!, title: e.target.value, updatedAt: Date.now() })}
                    className="writer-filename" placeholder="Untitled document" />
                </div>
                <span role="status" className={'writer-save-status ' + (status === 'failed' ? 'text-danger-text font-semibold' : 'text-ink-muted')}>
                  {status === 'saved' ? <><Check className="h-3.5 w-3.5 text-accent-strong" aria-hidden="true" /> Saved locally</>
                    : status === 'failed' ? 'Not saved' : <><LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Saving…</>}
                </span>
              </> : <>
                <h1 className="truncate text-base font-bold text-ink font-display">Written documents</h1>
                <p className="text-xs text-ink-muted">Private workspace · local drafts</p>
              </>}
            </div>
          </div>
          {draft ? (
            <div className="writer-document-actions">
              {status === 'failed' && <button type="button" title="Retry local save" onClick={() => void flush()} className={button}>Retry save</button>}
              <button type="button" aria-label="Backup" title="Download editable JSON backup" className="writer-doc-action" onClick={() => { if (current.current) download(new Blob([serializeWriterBackup(current.current)], { type: 'application/json' }), safeName(current.current.title) + '.writer.json'); }}>
                <Download className="h-4 w-4" aria-hidden="true" /><span className="writer-action-label">Backup</span>
              </button>
              <button type="button" aria-label="Print / PDF" title="Open browser print / Save as PDF" className="writer-doc-action" onClick={() => window.print()}>
                <Printer className="h-4 w-4" aria-hidden="true" /><span className="writer-action-label">Print / PDF</span>
              </button>
              <button type="button" aria-label="Word (.docx)" title="Download editable Word document" className={primary + ' writer-word-action'} onClick={() => { if (current.current) download(createWriterDocx(current.current), safeName(current.current.title) + '.docx'); }}>
                <Download className="h-4 w-4" aria-hidden="true" /> <span>Word (.docx)</span>
              </button>
            </div>
          ) : (
            <div className="writer-manager-actions">
              <input ref={importRef} type="file" accept=".writer.json,.json,application/json" aria-label="Import writer backup" className="hidden" onChange={e => void importDraft(e.currentTarget.files?.[0])} />
              <input ref={documentImportRef} type="file" accept=".docx,.txt" aria-label="Import Word or text file" className="hidden" onChange={e => void importDocument(e.currentTarget.files?.[0])} />
              <button type="button" className={button} disabled={busy || loading} onClick={() => importRef.current?.click()}><Upload className="h-4 w-4" /> Import backup</button>
              <button type="button" className={button} disabled={busy || loading} onClick={() => documentImportRef.current?.click()}><FileText className="h-4 w-4" /> Import DOCX / TXT</button>
              <button type="button" className={primary} disabled={busy || loading} onClick={() => void create()}><FilePlus2 className="h-4 w-4" /> New document</button>
            </div>
          )}
        </div>
        {draft && (
          <div role="toolbar" aria-label="Text formatting" className="writer-format-bar">
            <div className="writer-tool-group">
              <div className="writer-style-control">
                <select aria-label="Paragraph style" title="Paragraph style" value={formatState.block} onChange={e => format('formatBlock', e.target.value)}>
                  <option value="p">Normal text</option>
                  <option value="h1">Heading 1</option>
                  <option value="h2">Heading 2</option>
                  <option value="h3">Heading 3</option>
                </select>
                <ChevronDown className="pointer-events-none h-3.5 w-3.5" aria-hidden="true" />
              </div>
            </div>
            <div className="writer-tool-group">{tools.slice(0, 3).map(renderFormatTool)}</div>
            <div className="writer-tool-group writer-color-group" ref={paletteRef}>
              {(['color', 'highlight'] as const).map(kind => {
                const Icon = kind === 'color' ? Baseline : Highlighter;
                const name = kind === 'color' ? 'Text color' : 'Highlight';
                return <div key={kind} className="writer-palette-anchor">
                  <button type="button" ref={el => { paletteButtonRefs.current[kind] = el; }} aria-label={name} title={name + ' (select text first)'} aria-expanded={palette === kind} aria-controls={'writer-palette-' + kind}
                    className={'writer-tool-button ' + (palette === kind ? 'writer-tool-active' : '')} onMouseDown={e => e.preventDefault()} onClick={() => setPalette(palette === kind ? null : kind)}>
                    <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                  </button>
                  {palette === kind && <div id={'writer-palette-' + kind} className="writer-palette" role="group" aria-label={name + ' palette'}>
                    <span className="writer-palette-title">{name}</span>
                    {!hasSelection && <p className="writer-palette-help">Select text first, then choose a color.</p>}
                    <div className="writer-palette-swatches">
                      {(kind === 'color' ? TEXT_COLORS : HIGHLIGHT_COLORS).map(([label, hex]) => <button type="button" key={hex} title={label} aria-label={name + ': ' + label}
                        disabled={!hasSelection} className="writer-swatch" onMouseDown={e => e.preventDefault()} onClick={() => applyColor(kind, hex)}>
                        <span className={kind === 'color' ? 'writer-text-swatch' : 'writer-highlight-swatch'} style={kind === 'color' ? { color: hex } : { backgroundColor: hex }} aria-hidden="true">{kind === 'color' ? 'A' : label === 'None' ? '×' : ''}</span>
                        <span>{label}</span>
                      </button>)}
                    </div>
                  </div>}
                </div>;
              })}
            </div>
            <div className="writer-tool-group">{tools.slice(3).map(renderFormatTool)}</div>
            <div className="writer-tool-group">
              <button type="button" aria-label="Insert simple table" title="Insert a simple 2 × 2 table" onMouseDown={e => e.preventDefault()} onClick={insertTable} className="writer-tool-button">
                <Table2 className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>
            </div>
            <span className="writer-toolbar-hint">A4 writing space</span>
          </div>
        )}
      </header>
      {(error || notice) && <div role={error ? 'alert' : 'status'} className={'writer-screen mx-4 mt-3 rounded-xl border p-3 text-xs sm:mx-6 ' + (error ? 'border-danger-line bg-danger-soft text-danger-text' : 'border-line bg-surface text-ink-muted')}>{error || notice}</div>}

      {draft ? (
        <>
          <div className="writer-screen writer-workspace">
            <article className="writer-sheet">
              <h1 className="writer-paper-title">{titleOf(draft)}</h1>
              <div role="textbox" aria-label="Document body" aria-multiline="true" spellCheck={true} ref={editorRef} contentEditable={!busy} suppressContentEditableWarning
                onInput={readEditor}
                onPaste={e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); readEditor(); }}
                onDrop={e => e.preventDefault()}
                className="writer-content writer-editor-body focus:outline-none"
                data-placeholder="Start writing here…" />
            </article>
          </div>
          <footer className="writer-screen writer-footer">
            <span>{wordCount} {wordCount === 1 ? 'word' : 'words'} · A4 print</span>
            <span><ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> Local-only editing</span>
          </footer>
          <article className="writer-print-only">
            <h1>{titleOf(draft)}</h1>
            <div className="writer-content" dangerouslySetInnerHTML={{ __html: printHtml }} />
          </article>
        </>
      ) : (
        <main className="writer-screen mx-auto w-full max-w-4xl p-4 sm:p-7">
          <div className="mb-5 rounded-2xl border border-line bg-surface p-5">
            <div className="flex items-center gap-2 text-xs font-bold text-accent-strong"><ShieldCheck className="h-4 w-4" /> OFFLINE WRITING</div>
            <h2 className="mt-2 text-2xl font-bold text-ink tracking-tight font-display">Write something from scratch.</h2>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-muted">Create an editable document or import a Word (.docx) or plain-text (.txt) copy. Your drafts live separately from scans. Writer backups are separate from scan workspace backups.</p>
          </div>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-ink">Your written documents</h2>
            <span className="text-xs text-ink-muted">{drafts.length} drafts</span>
          </div>
          {loading ? <p role="status" className="p-6 text-sm text-ink-muted">Loading local documents…</p> :
            !drafts.length ? <div className="rounded-2xl border border-dashed border-line p-8 text-center"><FileText className="mx-auto mb-3 h-8 w-8 text-ink-muted" /><p className="text-sm text-ink-muted">No written documents yet.</p><button type="button" className={primary + ' mt-4'} onClick={() => void create()} disabled={busy}>Create your first document</button></div> :
            <ul className="grid gap-3 sm:grid-cols-2">
              {drafts.map(item => (
                <li key={item.id} className="flex items-center gap-2 rounded-xl border border-line bg-surface p-3">
                  <button type="button" className="flex min-w-0 flex-1 items-center gap-3 rounded-lg p-2 text-left hover:bg-surface-subtle cursor-pointer" onClick={() => openDraft(item)}>
                    <span className="rounded-lg bg-accent-soft p-2 text-accent-strong"><FileText className="h-5 w-5" /></span>
                    <span className="min-w-0"><span className="block truncate text-sm font-bold text-ink">{titleOf(item)}</span><span className="text-xs text-ink-muted">{new Date(item.updatedAt).toLocaleString()}</span></span>
                  </button>
                  <button type="button" title="Download editable backup" aria-label={'Back up ' + titleOf(item)} className={button + ' !px-2'} onClick={() => download(new Blob([serializeWriterBackup(item)], { type: 'application/json' }), safeName(item.title) + '.writer.json')}><Download className="h-4 w-4" /></button>
                  <button type="button" aria-label={'Delete ' + titleOf(item)} className={button + ' !px-2'} onClick={() => setDeleteTarget(item)}><Trash2 className="h-4 w-4" /></button>
                </li>
              ))}
            </ul>}
          {deleteTarget && (
            <div role="alertdialog" aria-modal="true" aria-labelledby="writer-delete-title" className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-4">
              <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-5 shadow-xl">
                <h3 id="writer-delete-title" className="font-bold text-ink">Delete this written document?</h3>
                <p className="my-3 text-sm text-ink-muted">“{titleOf(deleteTarget)}” will be removed from local writer storage. This does not affect your scans.</p>
                <div className="flex justify-end gap-2"><button autoFocus type="button" className={button} onClick={() => setDeleteTarget(null)} disabled={busy}>Cancel</button><button type="button" className="rounded-lg bg-red-600 px-3 text-xs font-bold text-white cursor-pointer disabled:opacity-50" onClick={() => void remove()} disabled={busy}>Delete document</button></div>
              </div>
            </div>
          )}
        </main>
      )}
    </section>
  );
}
