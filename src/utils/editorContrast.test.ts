import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

// Check the source-of-truth token pairs consumed by filled editor controls.
// Browser smoke tests separately exercise these classes on the actual UI.
const css = readFileSync(new URL('../index.css', import.meta.url), 'utf-8');
const sections = {
  light: css.match(/:root\s*\{\s*--c-canvas:[^}]+\}/)?.[0] ?? '',
  dark: css.match(/\.dark\s*\{\s*color-scheme:[^}]+\}/)?.[0] ?? '',
};
function token(theme: keyof typeof sections, name: string): string {
  const value = sections[theme].match(new RegExp(`--c-${name}: (#(?:[0-9a-fA-F]{6}));`))?.[1];
  assert.ok(value, `Missing ${theme} token ${name}`);
  return value;
}
function luminance(color: string): number {
  const channel = (index: number) => parseInt(color.slice(index, index + 2), 16) / 255;
  const srgb = (v: number) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  return 0.2126 * srgb(channel(1)) + 0.7152 * srgb(channel(3)) + 0.0722 * srgb(channel(5));
}
function contrast(foreground: string, background: string): number {
  const fg = luminance(foreground), bg = luminance(background);
  return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
}
for (const theme of ['light', 'dark'] as const) {
  test(`${theme} filled editor actions keep 4.5:1 text contrast, including hover`, () => {
    for (const background of ['accent-action', 'accent-action-hover']) {
      const ratio = contrast(token(theme, 'accent-ink'), token(theme, background));
      assert.ok(ratio >= 4.5, `${theme} ${background} contrast: ${ratio.toFixed(2)}:1`);
    }
  });
  test(`${theme} inactive control text remains legible on the editor surface`, () => {
    const ratio = contrast(token(theme, 'ink-soft'), token(theme, 'surface'));
    assert.ok(ratio >= 4.5, `${theme} inactive control contrast: ${ratio.toFixed(2)}:1`);
  });
}
