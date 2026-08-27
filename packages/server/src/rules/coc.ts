import type { CocCheckResult, CocOutcome, CocSheet, SanCheckResult } from '@fateweaver/shared';
import { defaultRng, rollD100WithDice, rollFormula, type Rng } from '../dice.ts';

export const COC_OUTCOME_TEXT: Record<CocOutcome, string> = {
  critical: '大成功！',
  extreme: '极难成功',
  hard: '困难成功',
  regular: '成功',
  fail: '失败',
  fumble: '大失败！',
};

/** CoC 7e 检定成功等级判断 */
export function cocOutcome(roll: number, target: number): CocOutcome {
  const fumbleThreshold = target < 50 ? 96 : 100;
  if (roll === 1) return 'critical';
  if (roll >= fumbleThreshold) return 'fumble';
  if (roll <= Math.floor(target / 5)) return 'extreme';
  if (roll <= Math.floor(target / 2)) return 'hard';
  if (roll <= target) return 'regular';
  return 'fail';
}

export function cocCheck(
  skill: string,
  target: number,
  bonusDice = 0,
  penaltyDice = 0,
  rng: Rng = defaultRng,
): CocCheckResult {
  const { roll, tensCandidates, units } = rollD100WithDice(bonusDice, penaltyDice, rng);
  const outcome = cocOutcome(roll, target);
  return {
    kind: 'coc',
    skill,
    target,
    roll,
    tensCandidates,
    units,
    bonusDice,
    penaltyDice,
    outcome,
    outcomeText: COC_OUTCOME_TEXT[outcome],
  };
}

/**
 * SAN 检定：d100 <= 当前 SAN 为成功。
 * lossFormula 形如 "1/1d6"（成功损失/失败损失），也接受单个公式表示两种情况相同。
 */
export function sanCheck(currentSan: number, lossFormula: string, rng: Rng = defaultRng): SanCheckResult {
  const { roll } = rollD100WithDice(0, 0, rng);
  const success = roll <= currentSan;
  const [succPart, failPart] = splitLossFormula(lossFormula);
  const chosen = success ? succPart : failPart;
  let loss = 0;
  let lossDetail = null;
  if (/^\d+$/.test(chosen)) {
    loss = parseInt(chosen, 10);
  } else if (chosen === '0' || chosen === '') {
    loss = 0;
  } else {
    lossDetail = rollFormula(chosen, rng);
    loss = Math.max(0, lossDetail.total);
  }
  const sanAfter = Math.max(0, currentSan - loss);
  return {
    kind: 'san',
    target: currentSan,
    roll,
    success,
    lossFormula,
    loss,
    lossDetail,
    sanBefore: currentSan,
    sanAfter,
  };
}

function splitLossFormula(f: string): [string, string] {
  const cleaned = f.replace(/\s+/g, '');
  if (cleaned.includes('/')) {
    const [a, b] = cleaned.split('/');
    return [a || '0', b || '0'];
  }
  return [cleaned, cleaned];
}

/** 在角色卡中查找技能/属性目标值（支持技能名、属性缩写、属性中文名） */
export function cocFindTarget(sheet: CocSheet, name: string): { label: string; value: number } | null {
  const trimmed = name.trim();
  if (trimmed in sheet.skills) return { label: trimmed, value: sheet.skills[trimmed] };
  const upper = trimmed.toUpperCase();
  if (upper in sheet.attributes) return { label: upper, value: sheet.attributes[upper] };
  const zhMap: Record<string, string> = {
    力量: 'STR',
    体质: 'CON',
    体型: 'SIZ',
    敏捷: 'DEX',
    外貌: 'APP',
    智力: 'INT',
    意志: 'POW',
    教育: 'EDU',
    幸运: 'LUK',
    理智: 'SAN',
  };
  if (trimmed === '理智' || upper === 'SAN') {
    return { label: '理智', value: sheet.resources.san.cur };
  }
  const attr = zhMap[trimmed];
  if (attr && attr in sheet.attributes) return { label: trimmed, value: sheet.attributes[attr] };
  // 模糊匹配技能（如 "侦察" -> "侦查" 不做，但允许前缀匹配）
  const fuzzy = Object.keys(sheet.skills).find((k) => k.includes(trimmed) || trimmed.includes(k));
  if (fuzzy) return { label: fuzzy, value: sheet.skills[fuzzy] };
  return null;
}
