import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, FileUp, Plus, ScanLine } from 'lucide-react';

interface Props {
  onScan: () => void;
  onUpload: () => void;
}

/** Desktop local-file and camera entry point. Does not perform any network upload. */
export function QuickCreateMenu({ onScan, onUpload }: Props) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const firstAction = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    firstAction.current?.focus();
    const handleOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !wrap.current?.contains(event.target)) setOpen(false);
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [open]);
  function run(action: () => void) {
    setOpen(false);
    trigger.current?.focus();
    action();
  }
  return (
    <div className="relative" ref={wrap} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <button type="button" ref={trigger} data-testid="top-nav-create"
        aria-label="Create or upload document" aria-expanded={open} aria-controls={open ? id : undefined}
        onClick={() => setOpen(value => !value)}
        className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-sm font-bold text-white hover:bg-accent-strong cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
        <Plus className="h-4 w-4" aria-hidden="true" />
        New <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      {open && (
        <div id={id} role="group" aria-label="New document actions"
          className="absolute z-50 w-[248px] rounded-xl border border-line bg-surface p-2 shadow-lg right-0 top-full mt-2">
          <button type="button" ref={firstAction} onClick={() => run(onScan)}
            className="flex w-full items-start gap-3 rounded-lg px-3 py-3 text-left text-ink hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-accent cursor-pointer">
            <ScanLine className="mt-0.5 h-5 w-5 shrink-0 text-accent-strong" aria-hidden="true" />
            <span><span className="block text-sm font-bold">Scan</span><span className="block text-xs text-ink-muted">Open the camera scanner</span></span>
          </button>
          <button type="button" onClick={() => run(onUpload)}
            className="flex w-full items-start gap-3 rounded-lg px-3 py-3 text-left text-ink hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-accent cursor-pointer">
            <FileUp className="mt-0.5 h-5 w-5 shrink-0 text-accent-strong" aria-hidden="true" />
            <span><span className="block text-sm font-bold">Upload document</span><span className="block text-xs leading-relaxed text-ink-muted">Word, TXT, PDF or image · local file</span></span>
          </button>
        </div>
      )}
    </div>
  );
}
