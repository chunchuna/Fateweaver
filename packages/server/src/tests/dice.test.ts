import { describe, expect, it } from 'vitest';
import { DiceError, rollD100WithDice, rollD20Advantage, rollFormula, type Rng } from '../dice.ts';

/** 依序返回预设值的伪随机源（0~1 之间） */
function seq(values: number[]): Rng {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)];
}

/** 返回会掷出指定骰面的 rng（面数 sides 时掷出 face） */
function faces(sides: number, list: number[]): Rng {
  let i = 0;
  return () => (list[Math.min(i++, list.length - 1)] - 1 + 0.0001) / sides;
}

describe('rollFormula 基础', () => {
  it('解析并计算 XdY+Z', () => {
    const r = rollFormula('2d6+3', faces(6, [4, 5]));
    expect(r.total).toBe(12);
    expect(r.parts).toHaveLength(2);
    expect(r.parts[0]).toMatchObject({ kind: 'dice', rolls: [4, 5], subtotal: 9 });
    expect(r.parts[1]).toMatchObject({ kind: 'const', value: 3, sign: 1 });
  });

  it('支持减法与多项', () => {
    const r = rollFormula('1d20-2+5', faces(20, [15]));
    expect(r.parts).toHaveLength(3);
    expect(r.total).toBe(18);
    const sum = r.parts.reduce((s, p) => s + p.sign * (p.kind === 'dice' ? p.subtotal : p.value), 0);
    expect(r.total).toBe(sum);
  });

  it('骰值始终在 1..Y 范围内', () => {
    for (let i = 0; i < 200; i++) {
      const r = rollFormula('4d8');
      const part = r.parts[0];
      if (part.kind !== 'dice') throw new Error('expected dice');
      for (const v of part.rolls) {
        expect(v).toBeGreaterThanOrEqual(1);
        expect(v).toBeLessThanOrEqual(8);
      }
    }
  });

  it('纯常数与省略个数：d20', () => {
    const r = rollFormula('d20', faces(20, [7]));
    expect(r.total).toBe(7);
  });

  it('拒绝非法公式', () => {
    expect(() => rollFormula('')).toThrow(DiceError);
    expect(() => rollFormula('abc')).toThrow(DiceError);
    expect(() => rollFormula('2d')).toThrow(DiceError);
    expect(() => rollFormula('999d6')).toThrow(DiceError);
    expect(() => rollFormula('1d1')).toThrow(DiceError);
    expect(() => rollFormula('2d6++3')).toThrow(DiceError);
  });
});

describe('kh/kl 取高取低', () => {
  it('2d20kh1 取高', () => {
    const r = rollFormula('2d20kh1', faces(20, [8, 17]));
    const part = r.parts[0];
    if (part.kind !== 'dice') throw new Error('expected dice');
    expect(part.kept).toEqual([17]);
    expect(part.dropped).toEqual([8]);
    expect(r.total).toBe(17);
  });

  it('4d6kh3（DnD 属性投法）', () => {
    const r = rollFormula('4d6kh3', faces(6, [1, 4, 5, 6]));
    expect(r.total).toBe(15);
  });

  it('2d20kl1 取低', () => {
    const r = rollFormula('2d20kl1', faces(20, [8, 17]));
    expect(r.total).toBe(8);
  });

  it('kh 数量超过骰数报错', () => {
    expect(() => rollFormula('2d6kh3')).toThrow(DiceError);
  });
});

describe('爆炸骰', () => {
  it('掷出最大值追加骰', () => {
    // 3d6!：第 1 颗 6（爆出 6，再爆出 2），第 2 颗 3，第 3 颗 6（爆出 1）
    const r = rollFormula('3d6!', faces(6, [6, 6, 2, 3, 6, 1]));
    const part = r.parts[0];
    if (part.kind !== 'dice') throw new Error('expected dice');
    expect(part.rolls).toEqual([6, 3, 6]);
    expect(part.exploded).toEqual([6, 2, 1]);
    expect(r.total).toBe(6 + 3 + 6 + 6 + 2 + 1);
  });

  it('爆炸有深度上限（不会死循环）', () => {
    const r = rollFormula('1d6!', () => 0.999);
    const part = r.parts[0];
    if (part.kind !== 'dice') throw new Error('expected dice');
    expect(part.exploded.length).toBeLessThanOrEqual(50);
  });
});

describe('优势/劣势', () => {
  it('优势取高', () => {
    const r = rollD20Advantage('adv', faces(20, [5, 18]));
    expect(r.rolls).toEqual([5, 18]);
    expect(r.picked).toBe(18);
  });
  it('劣势取低', () => {
    const r = rollD20Advantage('dis', faces(20, [5, 18]));
    expect(r.picked).toBe(5);
  });
  it('普通单骰', () => {
    const r = rollD20Advantage('none', faces(20, [11]));
    expect(r.rolls).toEqual([11]);
    expect(r.picked).toBe(11);
  });
});

describe('CoC d100 奖励/惩罚骰', () => {
  it('无奖惩：单十位骰 + 个位骰', () => {
    // units=7 (0.7), tens=30 (0.3)
    const r = rollD100WithDice(0, 0, seq([0.7, 0.3]));
    expect(r.units).toBe(7);
    expect(r.tensCandidates).toEqual([30]);
    expect(r.roll).toBe(37);
  });

  it('00+0 视为 100', () => {
    const r = rollD100WithDice(0, 0, seq([0.0, 0.0]));
    expect(r.roll).toBe(100);
  });

  it('奖励骰取最小组合', () => {
    // units=5, tens 候选 40 与 10 → 45 vs 15，取 15
    const r = rollD100WithDice(1, 0, seq([0.5, 0.4, 0.1]));
    expect(r.tensCandidates).toEqual([40, 10]);
    expect(r.roll).toBe(15);
  });

  it('惩罚骰取最大组合', () => {
    const r = rollD100WithDice(0, 1, seq([0.5, 0.4, 0.1]));
    expect(r.roll).toBe(45);
  });

  it('奖惩相抵', () => {
    const r = rollD100WithDice(2, 2, seq([0.5, 0.4]));
    expect(r.tensCandidates).toHaveLength(1);
    expect(r.roll).toBe(45);
  });

  it('结果始终在 1..100', () => {
    for (let i = 0; i < 500; i++) {
      const r = rollD100WithDice(1, 0);
      expect(r.roll).toBeGreaterThanOrEqual(1);
      expect(r.roll).toBeLessThanOrEqual(100);
    }
  });
});
