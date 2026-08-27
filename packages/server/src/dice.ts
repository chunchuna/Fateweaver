import type { ConstPart, DicePart, DiceResult } from '@fateweaver/shared';

const MAX_DICE = 100;
const MAX_SIDES = 10000;
const MAX_EXPLODE_DEPTH = 50;
const MAX_PARTS = 20;

export type Rng = () => number;

export const defaultRng: Rng = () => Math.random();

export function rollDie(sides: number, rng: Rng = defaultRng): number {
  return Math.floor(rng() * sides) + 1;
}

interface DiceTermSpec {
  count: number;
  sides: number;
  explode: boolean;
  keep: { mode: 'h' | 'l'; n: number } | null;
}

const TERM_RE = /^(\d*)d(\d+)(!)?(?:k([hl])(\d+))?$/i;

/**
 * 解析并掷骰。支持：
 *   XdY、XdY+Z、XdY+AdB-C（多项加减）
 *   XdY!  爆炸骰（掷出最大值追加一颗）
 *   XdYkhN / XdYklN 取高/取低 N 颗
 */
export function rollFormula(formula: string, rng: Rng = defaultRng): DiceResult {
  const cleaned = formula.replace(/\s+/g, '').toLowerCase();
  if (!cleaned) throw new DiceError('骰子公式为空');
  if (cleaned.length > 200) throw new DiceError('骰子公式过长');

  // 拆分为带符号的项
  const tokens: Array<{ sign: 1 | -1; body: string }> = [];
  let i = 0;
  let sign: 1 | -1 = 1;
  if (cleaned[0] === '+' || cleaned[0] === '-') {
    sign = cleaned[0] === '-' ? -1 : 1;
    i = 1;
  }
  let cur = '';
  for (; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch === '+' || ch === '-') {
      if (!cur) throw new DiceError(`无法解析公式：${formula}`);
      tokens.push({ sign, body: cur });
      cur = '';
      sign = ch === '-' ? -1 : 1;
    } else {
      cur += ch;
    }
  }
  if (!cur) throw new DiceError(`无法解析公式：${formula}`);
  tokens.push({ sign, body: cur });

  if (tokens.length > MAX_PARTS) throw new DiceError('公式项数过多');

  const parts: Array<DicePart | ConstPart> = [];
  let total = 0;

  for (const token of tokens) {
    if (/^\d+$/.test(token.body)) {
      const value = parseInt(token.body, 10);
      parts.push({ kind: 'const', sign: token.sign, value });
      total += token.sign * value;
      continue;
    }
    const spec = parseDiceTerm(token.body, formula);
    const part = rollDiceTerm(spec, token.sign, token.body, rng);
    parts.push(part);
    total += token.sign * part.subtotal;
  }

  return { formula: formula.trim(), parts, total };
}

export class DiceError extends Error {}

function parseDiceTerm(body: string, original: string): DiceTermSpec {
  const m = TERM_RE.exec(body);
  if (!m) throw new DiceError(`无法解析骰子项 "${body}"（公式：${original}）`);
  const count = m[1] ? parseInt(m[1], 10) : 1;
  const sides = parseInt(m[2], 10);
  const explode = !!m[3];
  const keep = m[4] ? { mode: m[4] as 'h' | 'l', n: parseInt(m[5], 10) } : null;
  if (count < 1 || count > MAX_DICE) throw new DiceError(`骰子数量必须在 1~${MAX_DICE} 之间`);
  if (sides < 2 || sides > MAX_SIDES) throw new DiceError(`骰子面数必须在 2~${MAX_SIDES} 之间`);
  if (keep && (keep.n < 1 || keep.n > count)) throw new DiceError('kh/kl 保留数量无效');
  if (explode && sides < 3) throw new DiceError('爆炸骰面数至少为 3');
  return { count, sides, explode, keep };
}

function rollDiceTerm(spec: DiceTermSpec, sign: 1 | -1, notation: string, rng: Rng): DicePart {
  const rolls: number[] = [];
  const exploded: number[] = [];
  for (let i = 0; i < spec.count; i++) {
    let v = rollDie(spec.sides, rng);
    rolls.push(v);
    if (spec.explode) {
      let depth = 0;
      while (v === spec.sides && depth < MAX_EXPLODE_DEPTH) {
        v = rollDie(spec.sides, rng);
        exploded.push(v);
        depth++;
      }
    }
  }

  let kept: number[];
  let dropped: number[];
  if (spec.keep) {
    const sorted = [...rolls].sort((a, b) => (spec.keep!.mode === 'h' ? b - a : a - b));
    kept = sorted.slice(0, spec.keep.n);
    dropped = sorted.slice(spec.keep.n);
  } else {
    kept = [...rolls];
    dropped = [];
  }

  const subtotal = kept.reduce((s, v) => s + v, 0) + exploded.reduce((s, v) => s + v, 0);
  return { kind: 'dice', notation, sign, rolls, kept, dropped, exploded, subtotal };
}

/** 优势/劣势：2d20 取高/取低，返回两颗骰与选中值 */
export function rollD20Advantage(
  advantage: 'none' | 'adv' | 'dis',
  rng: Rng = defaultRng,
): { rolls: number[]; picked: number } {
  if (advantage === 'none') {
    const v = rollDie(20, rng);
    return { rolls: [v], picked: v };
  }
  const a = rollDie(20, rng);
  const b = rollDie(20, rng);
  return { rolls: [a, b], picked: advantage === 'adv' ? Math.max(a, b) : Math.min(a, b) };
}

/**
 * CoC d100 奖励/惩罚骰。
 * 掷 1 颗个位骰(0-9) 与 1+N 颗十位骰(00-90)；
 * 奖励骰取组合后最小值，惩罚骰取最大值。00+0 视作 100。
 */
export function rollD100WithDice(
  bonusDice: number,
  penaltyDice: number,
  rng: Rng = defaultRng,
): { roll: number; tensCandidates: number[]; units: number } {
  const net = Math.max(0, bonusDice) - Math.max(0, penaltyDice);
  const extra = Math.min(Math.abs(net), 3);
  const units = Math.floor(rng() * 10); // 0-9
  const tensCount = 1 + extra;
  const tensCandidates: number[] = [];
  for (let i = 0; i < tensCount; i++) {
    tensCandidates.push(Math.floor(rng() * 10) * 10); // 0,10,...,90
  }
  const combine = (tens: number) => {
    const v = tens + units;
    return v === 0 ? 100 : v;
  };
  const values = tensCandidates.map(combine);
  let roll: number;
  if (net > 0) {
    roll = Math.min(...values);
  } else if (net < 0) {
    roll = Math.max(...values);
  } else {
    roll = values[0];
  }
  return { roll, tensCandidates, units };
}

export function formatDiceResult(r: DiceResult): string {
  const partStrs = r.parts.map((p) => {
    const signStr = p.sign === -1 ? '-' : '';
    if (p.kind === 'const') return `${signStr}${p.value}`;
    let s = `${signStr}${p.notation}[${p.rolls.join(',')}`;
    if (p.dropped.length) s += ` 弃(${p.dropped.join(',')})`;
    if (p.exploded.length) s += ` 爆(${p.exploded.join(',')})`;
    s += ']';
    return s;
  });
  return `${r.formula} = ${partStrs.join(' + ').replace(/\+ -/g, '- ')} = ${r.total}`;
}
