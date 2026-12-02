import { describe, expect, it } from 'vitest';
import {
  MODE_THEMES,
  NEUTRAL_SANCTUM_THEME,
  PROLOGUE_THEME,
  REGION_THEMES,
  resolveUiTheme,
  themeCssVars,
  themeForRegionIndex,
} from './regionTheme';

describe('regionTheme', () => {
  it('assigns distinct prologue and 9 region themes plus fallback', () => {
    expect(REGION_THEMES).toHaveLength(9);
    expect(themeForRegionIndex(0, true)).toBe(PROLOGUE_THEME);
    expect(themeForRegionIndex(-1)).toBe(PROLOGUE_THEME);
    expect(themeForRegionIndex(4)).toBe(REGION_THEMES[4]);
    expect(themeForRegionIndex(99)).toBe(NEUTRAL_SANCTUM_THEME);
  });

  it('resolves world map, normal battle, prologue, and special modes cleanly', () => {
    expect(resolveUiTheme({ inBattle: false, mapRegionIdx: 0, prologueDone: false })).toBe(PROLOGUE_THEME);
    expect(resolveUiTheme({ inBattle: false, mapRegionIdx: 3, prologueDone: true })).toBe(REGION_THEMES[3]);
    expect(resolveUiTheme({ inBattle: true, battleMode: 'normal', battleLevelKey: 'PRE', battleLevelIdx: 0, mapRegionIdx: 2 })).toBe(PROLOGUE_THEME);
    expect(resolveUiTheme({ inBattle: true, battleMode: 'normal', battleLevelKey: 'A2', battleLevelIdx: 1, mapRegionIdx: 0 })).toBe(REGION_THEMES[1]);
    expect(resolveUiTheme({ inBattle: true, battleMode: 'golden', mapRegionIdx: 4 })).toBe(MODE_THEMES.golden);
    expect(resolveUiTheme({ inBattle: true, battleMode: 'worldBoss', mapRegionIdx: 4 })).toBe(MODE_THEMES.worldBoss);
    expect(resolveUiTheme({ inBattle: true, battleMode: 'unknownMode', mapRegionIdx: 4 })).toBe(NEUTRAL_SANCTUM_THEME);
  });

  it('exports valid CSS custom properties without overlapping status colors', () => {
    const vars = themeCssVars(REGION_THEMES[5]);
    expect(Object.keys(vars)).toEqual([
      '--region-accent',
      '--region-accent-dark',
      '--region-tint',
      '--region-glow',
      '--region-canvas-edge',
    ]);
  });
});
