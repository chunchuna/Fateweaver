import { describe, expect, it } from 'vitest';
import { dndCheck, dndFindModifier, dndInitiative } from '../rules/dnd.ts';
import { abilityMod, createDndSheet } from '@fateweaver/shared';
import type { Rng } from '../dice.ts';

function faces(sides: number, list: number[]): Rng {
  let i = 0;
  return () => (list[Math.min(i++, list.length - 1)] - 1 + 0.0001) / sides;
}

describe('abilityMod', () => {
  it('标准调整值表', () => {
    expect(abilityMod(10)).toBe(0);
    expect(abilityMod(11)).toBe(0);
    expect(abilityMod(12)).toBe(1);
    expect(abilityMod(8)).toBe(-1);
    expect(abilityMod(20)).toBe(5);
    expect(abilityMod(3)).toBe(-4);
  });
});

describe('dndCheck', () => {
  it('普通检定：d20+mod vs DC', () => {
    const r = dndCheck('察觉', 3, 15, 'none', faces(20, [12]));
    expect(r.total).toBe(15);
    expect(r.outcome).toBe('success');
  });

  it('未达 DC 失败', () => {
    const r = dndCheck('察觉', 3, 15, 'none', faces(20, [11]));
    expect(r.total).toBe(14);
    expect(r.outcome).toBe('fail');
  });

  it('优势取高', () => {
    const r = dndCheck('隐匿', 0, 10, 'adv', faces(20, [4, 16]));
    expect(r.rolls).toEqual([4, 16]);
    expect(r.pickedRoll).toBe(16);
    expect(r.outcome).toBe('success');
  });

  it('劣势取低', () => {
    const r = dndCheck('隐匿', 0, 10, 'dis', faces(20, [4, 16]));
    expect(r.pickedRoll).toBe(4);
    expect(r.outcome).toBe('fail');
  });

  it('自然 20 大成功', () => {
    const r = dndCheck('攻击', -5, 30, 'none', faces(20, [20]));
    expect(r.outcome).toBe('crit');
  });

  it('自然 1 大失败', () => {
    const r = dndCheck('攻击', 99, 5, 'none', faces(20, [1]));
    expect(r.outcome).toBe('fumble');
  });

  it('无 DC 时仍产出结果', () => {
    const r = dndCheck('力量检定', 2, null, 'none', faces(20, [10]));
    expect(r.total).toBe(12);
    expect(r.dc).toBeNull();
  });
});

describe('dndFindModifier 角色卡解析', () => {
  const sheet = createDndSheet('阿尔文');
  // STR14 DEX12 CON14 INT10 WIS10 CHA10, prof+2, 熟练：运动/察觉，豁免：STR/CON

  it('熟练技能含熟练加值', () => {
    expect(dndFindModifier(sheet, '运动')).toEqual({ label: '运动', modifier: 2 + 2 });
  });
  it('非熟练技能仅属性调整', () => {
    expect(dndFindModifier(sheet, '隐匿')).toEqual({ label: '隐匿', modifier: 1 });
  });
  it('豁免检定', () => {
    expect(dndFindModifier(sheet, '力量豁免')).toEqual({ label: '力量豁免', modifier: 4 });
    expect(dndFindModifier(sheet, '敏捷豁免')).toEqual({ label: '敏捷豁免', modifier: 1 });
  });
  it('属性检定', () => {
    expect(dndFindModifier(sheet, 'DEX')).toEqual({ label: '敏捷检定', modifier: 1 });
    expect(dndFindModifier(sheet, '魅力')).toEqual({ label: '魅力检定', modifier: 0 });
  });
  it('攻击解析', () => {
    expect(dndFindModifier(sheet, '长剑')).toEqual({ label: '长剑攻击', modifier: 4 });
  });
  it('未知返回 null', () => {
    expect(dndFindModifier(sheet, '不存在的技能')).toBeNull();
  });
});

describe('先攻', () => {
  it('d20 + DEX 调整值', () => {
    const sheet = createDndSheet('测试');
    sheet.abilities.DEX = 16; // +3
    expect(dndInitiative(sheet, faces(20, [10]))).toBe(13);
  });
});
