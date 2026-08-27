import type { CheckResult, DiceResult } from '@fateweaver/shared';

export function formatDice(r: DiceResult): string {
  const partStrs = r.parts.map((p) => {
    const sign = p.sign === -1 ? '-' : '';
    if (p.kind === 'const') return `${sign}${p.value}`;
    let s = `${sign}${p.notation}[${p.rolls.join(',')}`;
    if (p.dropped.length) s += ` 弃${p.dropped.join(',')}`;
    if (p.exploded.length) s += ` 爆${p.exploded.join(',')}`;
    s += ']';
    return s;
  });
  return `${partStrs.join(' + ').replace(/\+ -/g, '- ')} = ${r.total}`;
}

export function outcomeColor(result: CheckResult): string {
  if (result.kind === 'coc') {
    switch (result.outcome) {
      case 'critical':
        return 'text-amber-300';
      case 'extreme':
        return 'text-emerald-300';
      case 'hard':
        return 'text-emerald-400';
      case 'regular':
        return 'text-emerald-500';
      case 'fail':
        return 'text-red-400';
      case 'fumble':
        return 'text-red-300 font-bold';
    }
  }
  if (result.kind === 'dnd') {
    switch (result.outcome) {
      case 'crit':
        return 'text-amber-300';
      case 'success':
        return 'text-emerald-400';
      case 'fail':
        return 'text-red-400';
      case 'fumble':
        return 'text-red-300 font-bold';
    }
  }
  return result.success ? 'text-emerald-400' : 'text-red-400';
}

export function describeCheck(result: CheckResult): string {
  if (result.kind === 'coc') {
    const dice =
      result.bonusDice > 0
        ? `（奖励骰×${result.bonusDice}）`
        : result.penaltyDice > 0
          ? `（惩罚骰×${result.penaltyDice}）`
          : '';
    return `${result.skill}检定${dice}：d100 = ${result.roll} / ${result.target}`;
  }
  if (result.kind === 'dnd') {
    const adv = result.advantage === 'adv' ? '（优势）' : result.advantage === 'dis' ? '（劣势）' : '';
    const mod = result.modifier >= 0 ? `+${result.modifier}` : `${result.modifier}`;
    const dc = result.dc !== null ? ` vs DC ${result.dc}` : '';
    const rolls = result.rolls.length > 1 ? `[${result.rolls.join(',')}]取${result.pickedRoll}` : `${result.pickedRoll}`;
    return `${result.label}${adv}：d20 ${rolls} ${mod} = ${result.total}${dc}`;
  }
  return `SAN 检定：d100 = ${result.roll} / ${result.target}，损失 ${result.loss} 点（${result.sanBefore} → ${result.sanAfter}）`;
}

export function fmtTime(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
