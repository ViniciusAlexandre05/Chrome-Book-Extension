import { describe, expect, it } from 'vitest';
import { parseHex } from './color.ts';
import { applyColorMatrix, pageRecolorMatrix, themePageRecolor } from './page-recolor.ts';
import { THEME_PRESET_IDS, THEME_PRESETS } from './presets.ts';

describe('pageRecolorMatrix', () => {
  it.each(THEME_PRESET_IDS)('%s: paper → page color, ink → text color, gray in between', (id) => {
    const t = THEME_PRESETS[id];
    const m = pageRecolorMatrix(t.page.foreground, t.page.background);
    expect(m).toHaveLength(20);
    const bg = parseHex(t.page.background);
    const fg = parseHex(t.page.foreground);
    expect(applyColorMatrix(m, [255, 255, 255])).toEqual([...bg]);
    expect(applyColorMatrix(m, [0, 0, 0])).toEqual([...fg]);
    // Mid gray lands halfway (luma is linear in the sRGB values).
    const mid = applyColorMatrix(m, [128, 128, 128]);
    mid.forEach((v, c) => {
      const expected = fg[c]! + ((bg[c]! - fg[c]!) * 128) / 255;
      expect(Math.abs(v - expected)).toBeLessThanOrEqual(1);
    });
  });

  it('keeps alpha unchanged', () => {
    expect(pageRecolorMatrix('#000000', '#ffffff').slice(15)).toEqual([0, 0, 0, 1, 0]);
  });

  it('is the identity on grays for black-on-white', () => {
    const m = pageRecolorMatrix('#000000', '#ffffff');
    expect(applyColorMatrix(m, [77, 77, 77])).toEqual([77, 77, 77]);
  });

  it('turns colored marks into theme-colored grays by luma', () => {
    // Pure red has luma 0.2126: a dark mark in a light theme, light in a dark theme.
    const night = THEME_PRESETS.night;
    const m = pageRecolorMatrix(night.page.foreground, night.page.background);
    const [r] = applyColorMatrix(m, [255, 0, 0]);
    const fgR = parseHex(night.page.foreground)[0];
    const bgR = parseHex(night.page.background)[0];
    expect(r).toBe(Math.round(fgR + (bgR - fgR) * 0.2126));
  });
});

describe('themePageRecolor', () => {
  it('is null when the book keeps its original colors', () => {
    expect(themePageRecolor(THEME_PRESETS.night, true)).toBeNull();
    expect(themePageRecolor(THEME_PRESETS.night, false)).toHaveLength(20);
  });
});
