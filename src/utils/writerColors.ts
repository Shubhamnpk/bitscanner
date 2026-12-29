// Only these fixed colors are accepted in the document model and exported markup.
export const TEXT_COLORS = [
  ['Default', '#222222'], ['Red', '#b91c1c'], ['Orange', '#9a3412'],
  ['Green', '#166534'], ['Blue', '#1d4ed8'], ['Purple', '#6d28d9'], ['Slate', '#475569'],
] as const;
export const HIGHLIGHT_COLORS = [
  ['None', '#ffffff'], ['Yellow', '#fef08a'], ['Green', '#bbf7d0'],
  ['Blue', '#bfdbfe'], ['Pink', '#fbcfe8'], ['Lavender', '#e9d5ff'],
] as const;
export type ColorKind = 'color' | 'highlight';

export function colorHex(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  const input = value.trim().toLowerCase();
  if (/^#?[0-9a-f]{6}$/.test(input)) return '#' + input.replace(/^#/, '');
  const rgb = input.match(/^rgb\(\s*(\d{1,3}),\s*(\d{1,3}),\s*(\d{1,3})\s*\)$/);
  if (rgb && rgb.slice(1).every(n => Number(n) <= 255)) return '#' + rgb.slice(1).map(n => Number(n).toString(16).padStart(2, '0')).join('');
}
export function safeWriterColor(value: unknown, kind: ColorKind): string | undefined {
  const hex = colorHex(value);
  const palette = kind === 'color' ? TEXT_COLORS : HIGHLIGHT_COLORS;
  return palette.slice(1).some(([, color]) => color === hex) ? hex : undefined;
}
// Word's common named highlights map to the closest readable paper palette.
// Other shading and foreground values remain default, with import warning.
const wordHighlights: Record<string, string> = {
  yellow: '#fef08a', green: '#bbf7d0', cyan: '#bfdbfe', blue: '#bfdbfe', magenta: '#fbcfe8',
};
export function wordHighlightColor(value: string): string | undefined {
  return safeWriterColor(wordHighlights[value], 'highlight');
}
