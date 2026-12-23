// 戰鬥邏輯畫布與固定隊形座標（純資料，無 Phaser 相依；MainScene 與 DOM 光束層共用單一來源）

export const BATTLE_PIXEL = 4;
export const BATTLE_LOW_W = 200;
export const BATTLE_LOW_H = 120;
export const BATTLE_LOGICAL_WIDTH = BATTLE_LOW_W * BATTLE_PIXEL;   // 800
export const BATTLE_LOGICAL_HEIGHT = BATTLE_LOW_H * BATTLE_PIXEL;  // 480

export const GROUND_ROW = 94; // 地面在低解析度的第 94 列（畫面 y = 376）
export const GROUND_Y = GROUND_ROW * BATTLE_PIXEL;

export const PLAYER_X = 230;
export const MONSTER_X = 580;

/** 固定 4 人縱深隊形（不隨隊伍人數改變） */
export const FORMATION = [
  { x: PLAYER_X + 20, dy: 0 },
  { x: PLAYER_X - 55, dy: -16 },
  { x: PLAYER_X - 115, dy: 10 },
  { x: PLAYER_X - 175, dy: -8 },
] as const;

/** 角色站在 homeY 時的胸口視覺偏移（地面向上約 50px） */
export const FIGHTER_CHEST_OFFSET_Y = -50;

/** 取得指定隊形格位的邏輯座標（胸口中心） */
export function formationChestPoint(slotIndex: number): { x: number; y: number } {
  const safeIdx = Number.isFinite(slotIndex)
    ? Math.max(0, Math.min(FORMATION.length - 1, Math.floor(slotIndex)))
    : 0;
  const pos = FORMATION[safeIdx];
  return {
    x: pos.x,
    y: GROUND_Y + pos.dy + FIGHTER_CHEST_OFFSET_Y,
  };
}
