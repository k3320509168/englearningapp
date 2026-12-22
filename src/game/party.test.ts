import { describe, expect, it } from 'vitest';
import { buildMember, buildParty } from './party';
import { playerStats } from './progression';
import { heroDef, heroStats } from './heroes';
import { ALL_WEAPONS } from './weapons';

describe('專武暴擊率、全隊生命光環與隊伍數值一致性', () => {
  const baseStats = playerStats({ upgrades: { hp: 0, atk: 0, combo: 0, gold: 0 } });

  it('英雄專武的暴擊率加成會正確套用至 crit', () => {
    const eclipseBase = buildMember('eclipse', null, baseStats);
    const eclipseArmed = buildMember('eclipse', null, baseStats, {
      weapons: { wp_eclipse: { level: 0, unlocked: true } },
    });
    expect(eclipseArmed.crit).toBeCloseTo(heroStats(heroDef('eclipse'), 0, 0).crit + 0.06, 6);
    expect(eclipseArmed.crit).toBeCloseTo(eclipseBase.crit + 0.06, 6);

    const labBase = buildMember('labyrinth', null, baseStats);
    const labArmed = buildMember('labyrinth', null, baseStats, {
      weapons: { wp_labyrinth: { level: 0, unlocked: true } },
    });
    expect(labArmed.crit).toBeCloseTo(labBase.crit + 0.12, 6);
  });

  it('宣稱全隊生命的專武會加成全隊且不會對持有者重複計算', () => {
    const baseParty = buildParty(['knight', 'sanctuary'], ['knight', 'sanctuary'], null, baseStats);
    const armedParty = buildParty(['knight', 'sanctuary'], ['knight', 'sanctuary'], null, baseStats, {
      weapons: { wp_sanctuary: { level: 0, unlocked: true } },
    });
    const baseKnight = baseParty.find(m => m.id === 'knight')!;
    const armedKnight = armedParty.find(m => m.id === 'knight')!;
    const armedSanc = armedParty.find(m => m.id === 'sanctuary')!;
    const sancHpBase = baseStats.maxHp * heroStats(heroDef('sanctuary'), 0, 0).hp;
    expect(armedKnight.maxHp).toBe(Math.round(baseKnight.maxHp * 1.15));
    expect(armedSanc.maxHp).toBe(Math.round(sancHpBase * 1.15));
  });

  it('兩把全隊生命專武會彼此疊加給所有隊員', () => {
    const baseParty = buildParty(['knight', 'sanctuary', 'chivalry'], ['knight', 'sanctuary', 'chivalry'], null, baseStats);
    const armedParty = buildParty(['knight', 'sanctuary', 'chivalry'], ['knight', 'sanctuary', 'chivalry'], null, baseStats, {
      weapons: {
        wp_sanctuary: { level: 0, unlocked: true },
        wp_chivalry: { level: 0, unlocked: true },
      },
    });
    for (const id of ['knight', 'sanctuary', 'chivalry'] as const) {
      const b = baseParty.find(m => m.id === id)!;
      const a = armedParty.find(m => m.id === id)!;
      expect(a.maxHp).toBe(Math.round(b.maxHp * (1 + 0.15 + 0.12)));
    }
  });

  it('所有文案寫「全隊生命」的專武皆標記 teamHp: true', () => {
    const teamHpWeapons = ALL_WEAPONS.filter(w => w.passiveDesc.includes('全隊生命'));
    expect(teamHpWeapons.length).toBeGreaterThanOrEqual(11);
    for (const w of teamHpWeapons) {
      expect(w.teamHp, `${w.id} 應標記 teamHp: true`).toBe(true);
    }
  });
});
