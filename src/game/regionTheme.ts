import { towerRegion } from './modes';
import { PROLOGUE_KEY } from './stageLayout';

export interface UiRegionTheme {
  id: string;
  label: string;
  sealName: string;
  accent: string;
  accentDark: string;
  tint: string;
  glow: string;
  canvasEdge: string;
}

export const PROLOGUE_THEME: UiRegionTheme = {
  id: 'prologue',
  label: '失語邊境',
  sealName: '破曉灰印',
  accent: '#78b8e0',
  accentDark: '#3f769b',
  tint: 'rgba(110, 168, 201, 0.14)',
  glow: 'rgba(120, 184, 224, 0.24)',
  canvasEdge: '#182438',
};

export const REGION_THEMES: readonly UiRegionTheme[] = [
  {
    id: 'r0',
    label: '翠綠草原',
    sealName: '風車青印',
    accent: '#6ee79a',
    accentDark: '#2f8f58',
    tint: 'rgba(84, 194, 118, 0.13)',
    glow: 'rgba(110, 231, 154, 0.22)',
    canvasEdge: '#172a26',
  },
  {
    id: 'r1',
    label: '迷霧森林',
    sealName: '螢光森印',
    accent: '#5cd6b8',
    accentDark: '#26806c',
    tint: 'rgba(72, 178, 152, 0.14)',
    glow: 'rgba(92, 214, 184, 0.24)',
    canvasEdge: '#14262b',
  },
  {
    id: 'r2',
    label: '碧藍海岸',
    sealName: '潮汐璃印',
    accent: '#4cc9f0',
    accentDark: '#2385b0',
    tint: 'rgba(76, 201, 240, 0.14)',
    glow: 'rgba(76, 201, 240, 0.24)',
    canvasEdge: '#15253c',
  },
  {
    id: 'r3',
    label: '黃金沙漠',
    sealName: '日落金印',
    accent: '#f7b955',
    accentDark: '#b9781f',
    tint: 'rgba(247, 185, 85, 0.14)',
    glow: 'rgba(247, 185, 85, 0.24)',
    canvasEdge: '#2a1e19',
  },
  {
    id: 'r4',
    label: '赤岩峽谷',
    sealName: '赤峽炎印',
    accent: '#ff8a5b',
    accentDark: '#b84c29',
    tint: 'rgba(255, 138, 91, 0.15)',
    glow: 'rgba(255, 138, 91, 0.25)',
    canvasEdge: '#2c1922',
  },
  {
    id: 'r5',
    label: '極光雪嶺',
    sealName: '極光霜印',
    accent: '#a9b8ff',
    accentDark: '#5b66b8',
    tint: 'rgba(169, 184, 255, 0.15)',
    glow: 'rgba(169, 184, 255, 0.25)',
    canvasEdge: '#1b1d3d',
  },
  {
    id: 'r6',
    label: '雷鳴高原',
    sealName: '風雷玄印',
    accent: '#9eb6ff',
    accentDark: '#4e63ad',
    tint: 'rgba(122, 148, 232, 0.16)',
    glow: 'rgba(158, 182, 255, 0.26)',
    canvasEdge: '#161b31',
  },
  {
    id: 'r7',
    label: '熔岩魔域',
    sealName: '黑曜熾印',
    accent: '#ff704d',
    accentDark: '#ad351f',
    tint: 'rgba(255, 112, 77, 0.16)',
    glow: 'rgba(255, 112, 77, 0.26)',
    canvasEdge: '#28131a',
  },
  {
    id: 'r8',
    label: '王城',
    sealName: '失語聖印',
    accent: '#d8b4fe',
    accentDark: '#8256ba',
    tint: 'rgba(182, 130, 245, 0.16)',
    glow: 'rgba(216, 180, 254, 0.26)',
    canvasEdge: '#1f1636',
  },
];

export const NEUTRAL_SANCTUM_THEME: UiRegionTheme = {
  id: 'sanctum',
  label: '失落聖域',
  sealName: '古語聖印',
  accent: '#ffd15c',
  accentDark: '#b8851a',
  tint: 'rgba(255, 209, 92, 0.12)',
  glow: 'rgba(255, 209, 92, 0.22)',
  canvasEdge: '#161838',
};

export const MODE_THEMES: Record<string, UiRegionTheme> = {
  golden: {
    id: 'golden',
    label: '黃金之路',
    sealName: '聖殿金印',
    accent: '#ffd15c',
    accentDark: '#c48f18',
    tint: 'rgba(255, 209, 92, 0.16)',
    glow: 'rgba(255, 209, 92, 0.28)',
    canvasEdge: '#261e12',
  },
  tower: {
    id: 'tower',
    label: '時空之塔',
    sealName: '星界輪印',
    accent: '#b497ff',
    accentDark: '#6f4ec2',
    tint: 'rgba(180, 151, 255, 0.16)',
    glow: 'rgba(180, 151, 255, 0.28)',
    canvasEdge: '#1b1636',
  },
  worldBoss: {
    id: 'worldBoss',
    label: '世界王突襲',
    sealName: '緋紅戰印',
    accent: '#ff6b81',
    accentDark: '#b8324a',
    tint: 'rgba(255, 107, 129, 0.16)',
    glow: 'rgba(255, 107, 129, 0.28)',
    canvasEdge: '#2b121c',
  },
  rush: {
    id: 'rush',
    label: '每日素材本',
    sealName: '熾橙試印',
    accent: '#ff9f43',
    accentDark: '#c26b17',
    tint: 'rgba(255, 159, 67, 0.15)',
    glow: 'rgba(255, 159, 67, 0.26)',
    canvasEdge: '#281912',
  },
  skill: {
    id: 'skill',
    label: '魔王挑戰',
    sealName: '禁忌銘印',
    accent: '#f472b6',
    accentDark: '#b03a7a',
    tint: 'rgba(244, 114, 182, 0.15)',
    glow: 'rgba(244, 114, 182, 0.25)',
    canvasEdge: '#27142b',
  },
};

export function themeForRegionIndex(regionIdx: number | null | undefined, isPrologueKey = false): UiRegionTheme {
  if (isPrologueKey || regionIdx === -1) return PROLOGUE_THEME;
  if (typeof regionIdx === 'number' && Number.isInteger(regionIdx) && regionIdx >= 0 && regionIdx < REGION_THEMES.length) {
    return REGION_THEMES[regionIdx];
  }
  return NEUTRAL_SANCTUM_THEME;
}

export function resolveUiTheme(params: {
  inBattle: boolean;
  battleMode?: string;
  battleLevelKey?: string;
  battleLevelIdx?: number;
  battleStageIdx?: number;
  mapRegionIdx: number;
  prologueDone?: boolean;
}): UiRegionTheme {
  if (!params.inBattle) {
    if (params.prologueDone === false) return PROLOGUE_THEME;
    return themeForRegionIndex(params.mapRegionIdx);
  }
  const mode = params.battleMode ?? 'normal';
  if (mode === 'normal') {
    const isPre = params.battleLevelKey === PROLOGUE_KEY;
    return themeForRegionIndex(params.battleLevelIdx, isPre);
  }
  if (mode === 'tower') {
    return typeof params.battleStageIdx === 'number'
      ? themeForRegionIndex(towerRegion(params.battleStageIdx + 1))
      : MODE_THEMES.tower;
  }
  if (MODE_THEMES[mode]) return MODE_THEMES[mode];
  if (mode === 'review' || mode === 'shard' || mode === 'placement' || mode === 'trial') {
    return themeForRegionIndex(params.mapRegionIdx);
  }
  return NEUTRAL_SANCTUM_THEME;
}

export function themeCssVars(theme: UiRegionTheme): Record<string, string> {
  return {
    '--region-accent': theme.accent,
    '--region-accent-dark': theme.accentDark,
    '--region-tint': theme.tint,
    '--region-glow': theme.glow,
    '--region-canvas-edge': theme.canvasEdge,
  };
}
