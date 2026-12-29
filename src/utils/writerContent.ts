import type { WriterBlock, WriterRun } from '../types/writer';
import { safeWriterColor } from './writerColors';

type Marks = Omit<WriterRun, 'text'>;

function appendRun(runs: WriterRun[], text: string, marks: Marks = {}) {
  if (!text) return;
  const prior = runs.at(-1);
  if (prior && !!prior.bold === !!marks.bold && !!prior.italic === !!marks.italic && !!prior.underline === !!marks.underline && prior.color === marks.color && prior.highlight === marks.highlight) {
    prior.text += text;
  } else runs.push({ text, ...marks });
}

function inlineRuns(node: Node, marks: Marks = {}, out: WriterRun[] = []): WriterRun[] {
  if (node.nodeType === Node.TEXT_NODE) {
    appendRun(out, node.textContent || '', marks);
  } else if (node instanceof HTMLElement) {
    const name = node.tagName.toLowerCase();
    if (name === 'script' || name === 'style' || name === 'svg' || name === 'iframe') return out;
    if (name === 'br') {
      appendRun(out, '\n', marks);
      return out;
    }
    const rawColor = node.style.color || (name === 'font' ? node.getAttribute('color') : '');
    const rawHighlight = node.style.backgroundColor;
    const next = {
      color: rawColor ? safeWriterColor(rawColor, 'color') : marks.color,
      highlight: rawHighlight ? safeWriterColor(rawHighlight, 'highlight') : marks.highlight,
      bold: marks.bold || ['b', 'strong'].includes(name) || node.style.fontWeight === 'bold' || Number(node.style.fontWeight) >= 600,
      italic: marks.italic || ['i', 'em'].includes(name) || node.style.fontStyle === 'italic',
      underline: marks.underline || name === 'u' || node.style.textDecoration.includes('underline'),
    };
    for (const child of node.childNodes) inlineRuns(child, next, out);
  }
  return out;
}

function readLine(el: HTMLElement): WriterRun[] {
  const runs = inlineRuns(el);
  if (runs.length === 1 && runs[0].text === '\n') return [];
  return runs;
}

/** Read known structures only; never preserve arbitrary markup from a browser editor. */
export function blocksFromEditor(root: HTMLElement): WriterBlock[] {
  const blocks: WriterBlock[] = [];
  // Browser editing commands sometimes create lists or paragraphs *inside* a
  // paragraph. Walk containers recursively so these blocks do not collapse
  // into one line when a draft is saved and reopened or exported.
  function visit(container: HTMLElement, heading?: 1 | 2 | 3, keepEmpty = false) {
    const before = blocks.length;
    let loose: WriterRun[] = [];
    const flush = () => {
      if (loose.length) {
        blocks.push({ kind: 'paragraph', heading, runs: loose.length === 1 && loose[0].text === '\n' ? [] : loose });
      }
      loose = [];
    };
    for (const node of container.childNodes) {
      if (!(node instanceof HTMLElement)) {
        inlineRuns(node, {}, loose);
        continue;
      }
      const name = node.tagName.toLowerCase();
      if (/^h[123]$/.test(name) || ['p', 'div'].includes(name)) {
        flush();
        const level = /^h[123]$/.test(name) ? Number(name[1]) as 1 | 2 | 3 : undefined;
        visit(node, level, true);
      } else if (name === 'ul' || name === 'ol') {
        flush();
        const items = Array.from(node.children).filter((item): item is HTMLElement => item instanceof HTMLElement && item.tagName === 'LI').map(readLine);
        if (items.length) blocks.push({ kind: 'list', ordered: name === 'ol', items });
      } else if (node instanceof HTMLTableElement) {
        flush();
        const rows = Array.from(node.rows).map((row) => Array.from(row.cells).map(readLine));
        if (rows.length && rows[0]?.length && rows.every((row) => row.length === rows[0].length)) blocks.push({ kind: 'table', rows });
      } else {
        inlineRuns(node, {}, loose);
      }
    }
    flush();
    if (keepEmpty && before === blocks.length) blocks.push({ kind: 'paragraph', heading, runs: [] });
  }
  visit(root);
  return blocks;
}

export function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}
function runsHtml(runs: WriterRun[]): string {
  return runs.map((run) => {
    let html = escapeHtml(run.text).replaceAll('\n', '<br>');
    if (run.bold) html = '<strong>' + html + '</strong>';
    if (run.italic) html = '<em>' + html + '</em>';
    if (run.underline) html = '<u>' + html + '</u>';
    const color = safeWriterColor(run.color, 'color'), highlight = safeWriterColor(run.highlight, 'highlight');
    const style = [color ? 'color:' + color : '', highlight ? 'background-color:' + highlight : ''].filter(Boolean).join(';');
    if (style) html = '<span style="' + style + '">' + html + '</span>';
    return html;
  }).join('') || '<br>';
}

export function blocksToHtml(blocks: WriterBlock[]): string {
  return blocks.map((block) => {
    if (block.kind === 'paragraph') {
      const tag = block.heading ? 'h' + block.heading : 'p';
      return '<' + tag + '>' + runsHtml(block.runs) + '</' + tag + '>';
    }
    if (block.kind === 'list') {
      const tag = block.ordered ? 'ol' : 'ul';
      return '<' + tag + '>' + block.items.map((item) => '<li>' + runsHtml(item) + '</li>').join('') + '</' + tag + '>';
    }
    return '<table><tbody>' + block.rows.map((row) => '<tr>' + row.map((cell) => '<td>' + runsHtml(cell) + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
  }).join('') || '<p><br></p>';
}
