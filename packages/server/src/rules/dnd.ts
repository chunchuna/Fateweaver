import type { DndCheckResult, DndOutcome, DndSheet } from '@fateweaver/shared';
import { abilityMod, DND_ABILITY_NAMES, DND_SKILLS } from '@fateweaver/shared';
import { defaultRng, rollD20Advantage, type Rng } from '../dice.ts';

export const DND_OUTCOME_TEXT: Record<DndOutcome, string> = {
  crit: '大成功（自然20）！',
  success: '成功',
  fail: '失败',
  fumble: '大失败（自然1）！',
};

/**
 * DnD 5e d20 检定。dc 为 null 时不判定成败（如先攻/纯属性检定），
 * 自然 20/1 始终标记为 crit/fumble。
 */
export function dndCheck(
  label: string,
  modifier: number,
  dc: number | null,
  advantage: 'none' | 'adv' | 'dis' = 'none',
  rng: Rng = defaultRng,
): DndCheckResult {
  const { rolls, picked } = rollD20Advantage(advantage, rng);
  const total = picked + modifier;
  let outcome: DndOutcome;
  if (picked === 20) outcome = 'crit';
  else if (picked === 1) outcome = 'fumble';
  else if (dc === null) outcome = total >= 10 ? 'success' : 'fail';
  else outcome = total >= dc ? 'success' : 'fail';
  return {
    kind: 'dnd',
    label,
    modifier,
    dc,
    rolls,
    pickedRoll: picked,
    total,
    advantage,
    outcome,
    outcomeText: DND_OUTCOME_TEXT[outcome],
  };
}

/**
 * 在 DnD 角色卡中解析检定名，返回标签与调整值。
 * 支持：技能名（含熟练加值）、属性名/缩写（属性检定）、"XX豁免"（豁免检定）、攻击名。
 */
export function dndFindModifier(sheet: DndSheet, name: string): { label: string; modifier: number } | null {
  const trimmed = name.trim();

  // 攻击
  const attack = sheet.attacks.find((a) => a.name === trimmed);
  if (attack) return { label: `${attack.name}攻击`, modifier: attack.bonus };

  // 豁免："力量豁免" / "STR豁免" / "STR save"
  const saveMatch = /^(.+?)(豁免|save)$/i.exec(trimmed);
  if (saveMatch) {
    const abilityKey = resolveAbility(saveMatch[1].trim());
    if (abilityKey) {
      const mod =
        abilityMod(sheet.abilities[abilityKey] ?? 10) +
        (sheet.saveProficiencies.includes(abilityKey) ? sheet.proficiencyBonus : 0);
      return { label: `${DND_ABILITY_NAMES[abilityKey]}豁免`, modifier: mod };
    }
  }

  // 技能
  if (trimmed in DND_SKILLS) {
    const abilityKey = DND_SKILLS[trimmed];
    const mod =
      abilityMod(sheet.abilities[abilityKey] ?? 10) +
      (sheet.skillProficiencies.includes(trimmed) ? sheet.proficiencyBonus : 0);
    return { label: trimmed, modifier: mod };
  }

  // 纯属性检定
  const abilityKey = resolveAbility(trimmed);
  if (abilityKey) {
    return { label: `${DND_ABILITY_NAMES[abilityKey]}检定`, modifier: abilityMod(sheet.abilities[abilityKey] ?? 10) };
  }

  // 模糊匹配技能
  const fuzzy = Object.keys(DND_SKILLS).find((k) => k.includes(trimmed) || trimmed.includes(k));
  if (fuzzy) {
    const ab = DND_SKILLS[fuzzy];
    const mod =
      abilityMod(sheet.abilities[ab] ?? 10) + (sheet.skillProficiencies.includes(fuzzy) ? sheet.proficiencyBonus : 0);
    return { label: fuzzy, modifier: mod };
  }

  return null;
}

function resolveAbility(name: string): string | null {
  const upper = name.toUpperCase();
  if (upper in DND_ABILITY_NAMES) return upper;
  const zh = Object.entries(DND_ABILITY_NAMES).find(([, v]) => v === name);
  return zh ? zh[0] : null;
}

/** 先攻：d20 + DEX 调整值 */
export function dndInitiative(sheet: DndSheet, rng: Rng = defaultRng): number {
  const { picked } = rollD20Advantage('none', rng);
  return picked + abilityMod(sheet.abilities.DEX ?? 10);
}
