import { describe, expect, it } from 'vitest';
import { cocCheck, cocFindTarget, cocOutcome, sanCheck } from '../rules/coc.ts';
import { createCocSheet } from '@fateweaver/shared';
import type { Rng } from '../dice.ts';

function seq(values: number[]): Rng {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)];
}

describe('CoC 7e 成功等级', () => {
  it('roll=1 大成功', () => {
    expect(cocOutcome(1, 50)).toBe('critical');
  });
  it('≤1/5 极难成功', () => {
    expect(cocOutcome(10, 50)).toBe('extreme');
    expect(cocOutcome(11, 50)).toBe('hard');
  });
  it('≤1/2 困难成功', () => {
    expect(cocOutcome(25, 50)).toBe('hard');
    expect(cocOutcome(26, 50)).toBe('regular');
  });
  it('≤目标 普通成功', () => {
    expect(cocOutcome(50, 50)).toBe('regular');
    expect(cocOutcome(51, 50)).toBe('fail');
  });
  it('技能<50 时 96-100 大失败', () => {
    expect(cocOutcome(96, 49)).toBe('fumble');
    expect(cocOutcome(95, 49)).toBe('fail');
  });
  it('技能≥50 时仅 100 大失败', () => {
    expect(cocOutcome(96, 50)).toBe('fail');
    expect(cocOutcome(100, 50)).toBe('fumble');
  });
});

describe('cocCheck', () => {
  it('返回完整检定结果', () => {
    // units=3, tens=20 → 23，目标 60 → hard(≤30)
    const r = cocCheck('侦查', 60, 0, 0, seq([0.3, 0.2]));
    expect(r.kind).toBe('coc');
    expect(r.roll).toBe(23);
    expect(r.outcome).toBe('hard');
    expect(r.skill).toBe('侦查');
  });

  it('奖励骰生效', () => {
    // units=9, tens: 70, 10 → 79 vs 19，奖励取 19，目标 40 → hard
    const r = cocCheck('聆听', 40, 1, 0, seq([0.9, 0.7, 0.1]));
    expect(r.roll).toBe(19);
    expect(r.outcome).toBe('hard');
    expect(r.bonusDice).toBe(1);
  });
});

describe('SAN 检定', () => {
  it('成功时按成功公式损失', () => {
    // d100: units=2, tens=10 → 12 ≤ 50 成功；loss "1/1d6" → 固定 1
    const r = sanCheck(50, '1/1d6', seq([0.2, 0.1]));
    expect(r.success).toBe(true);
    expect(r.loss).toBe(1);
    expect(r.sanAfter).toBe(49);
  });

  it('失败时掷失败公式', () => {
    // d100: units=9, tens=80 → 89 > 30 失败；1d6 用后续 rng：0.999 → 6
    const r = sanCheck(30, '0/1d6', seq([0.9, 0.8, 0.999]));
    expect(r.success).toBe(false);
    expect(r.loss).toBe(6);
    expect(r.sanAfter).toBe(24);
  });

  it('SAN 不会降到 0 以下', () => {
    const r = sanCheck(2, '10/10', seq([0.5, 0.5]));
    expect(r.sanAfter).toBe(0);
  });

  it('单一公式对成功失败通用', () => {
    const r = sanCheck(50, '2', seq([0.2, 0.1]));
    expect(r.loss).toBe(2);
  });
});

describe('cocFindTarget 角色卡查找', () => {
  const sheet = createCocSheet('测试员');

  it('按技能名查找', () => {
    expect(cocFindTarget(sheet, '侦查')).toEqual({ label: '侦查', value: 25 });
  });
  it('按属性缩写查找', () => {
    expect(cocFindTarget(sheet, 'STR')).toEqual({ label: 'STR', value: 50 });
  });
  it('按属性中文名查找', () => {
    expect(cocFindTarget(sheet, '力量')).toEqual({ label: '力量', value: 50 });
  });
  it('理智使用当前 SAN 值', () => {
    sheet.resources.san.cur = 42;
    expect(cocFindTarget(sheet, '理智')).toEqual({ label: '理智', value: 42 });
  });
  it('找不到返回 null', () => {
    expect(cocFindTarget(sheet, '龙语')).toBeNull();
  });
});
