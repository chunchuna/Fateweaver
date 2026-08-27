import type { CharacterSheet, CocSheet, DndSheet, Ruleset } from './types.js';

// ============ CoC 7e ============

export const COC_ATTRIBUTES = ['STR', 'CON', 'SIZ', 'DEX', 'APP', 'INT', 'POW', 'EDU', 'LUK'] as const;

export const COC_ATTRIBUTE_NAMES: Record<string, string> = {
  STR: '力量',
  CON: '体质',
  SIZ: '体型',
  DEX: '敏捷',
  APP: '外貌',
  INT: '智力',
  POW: '意志',
  EDU: '教育',
  LUK: '幸运',
};

/** CoC 7e 常用技能与默认初始值 */
export const COC_DEFAULT_SKILLS: Record<string, number> = {
  会计: 5,
  人类学: 1,
  估价: 5,
  考古学: 1,
  取悦: 15,
  攀爬: 20,
  计算机使用: 5,
  信用评级: 0,
  克苏鲁神话: 0,
  乔装: 5,
  闪避: 0, // = DEX/2
  汽车驾驶: 20,
  电气维修: 10,
  电子学: 1,
  话术: 5,
  '格斗(斗殴)': 25,
  '射击(手枪)': 20,
  '射击(步霰)': 25,
  急救: 30,
  历史: 5,
  恐吓: 15,
  跳跃: 20,
  母语: 0, // = EDU
  法律: 5,
  图书馆使用: 20,
  聆听: 20,
  锁匠: 1,
  机械维修: 10,
  医学: 1,
  博物学: 10,
  领航: 10,
  神秘学: 5,
  操作重型机械: 1,
  说服: 10,
  精神分析: 1,
  心理学: 10,
  骑术: 5,
  妙手: 10,
  侦查: 25,
  潜行: 20,
  游泳: 20,
  投掷: 20,
  追踪: 10,
};

export function createCocSheet(name: string): CocSheet {
  const attributes: Record<string, number> = {
    STR: 50,
    CON: 50,
    SIZ: 50,
    DEX: 50,
    APP: 50,
    INT: 50,
    POW: 50,
    EDU: 50,
    LUK: 50,
  };
  const skills = { ...COC_DEFAULT_SKILLS };
  skills['闪避'] = Math.floor(attributes.DEX / 2);
  skills['母语'] = attributes.EDU;
  const hpMax = Math.floor((attributes.CON + attributes.SIZ) / 10);
  return {
    ruleset: 'coc7e',
    name,
    occupation: '调查员',
    age: 28,
    attributes,
    resources: {
      hp: { cur: hpMax, max: hpMax },
      san: { cur: attributes.POW, max: 99 },
      mp: { cur: Math.floor(attributes.POW / 5), max: Math.floor(attributes.POW / 5) },
    },
    skills,
    background: '',
    inventory: [
      { name: '手电筒', qty: 1 },
      { name: '笔记本与钢笔', qty: 1 },
    ],
    status: [],
  };
}

/** 依据属性重算 CoC 派生资源（保持当前值不超过新上限） */
export function recalcCocDerived(sheet: CocSheet): void {
  const hpMax = Math.floor(((sheet.attributes.CON ?? 0) + (sheet.attributes.SIZ ?? 0)) / 10);
  const mpMax = Math.floor((sheet.attributes.POW ?? 0) / 5);
  sheet.resources.hp.max = hpMax;
  sheet.resources.hp.cur = Math.min(sheet.resources.hp.cur, hpMax);
  sheet.resources.mp.max = mpMax;
  sheet.resources.mp.cur = Math.min(sheet.resources.mp.cur, mpMax);
}

// ============ DnD 5e ============

export const DND_ABILITIES = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'] as const;

export const DND_ABILITY_NAMES: Record<string, string> = {
  STR: '力量',
  DEX: '敏捷',
  CON: '体质',
  INT: '智力',
  WIS: '感知',
  CHA: '魅力',
};

/** DnD 5e 技能 -> 关联属性 */
export const DND_SKILLS: Record<string, string> = {
  运动: 'STR',
  体操: 'DEX',
  巧手: 'DEX',
  隐匿: 'DEX',
  奥秘: 'INT',
  历史: 'INT',
  调查: 'INT',
  自然: 'INT',
  宗教: 'INT',
  驯兽: 'WIS',
  洞悉: 'WIS',
  医药: 'WIS',
  察觉: 'WIS',
  生存: 'WIS',
  欺瞒: 'CHA',
  威吓: 'CHA',
  表演: 'CHA',
  游说: 'CHA',
};

export function abilityMod(score: number): number {
  return Math.floor((score - 10) / 2);
}

export function createDndSheet(name: string): DndSheet {
  return {
    ruleset: 'dnd5e',
    name,
    clazz: '战士',
    race: '人类',
    level: 1,
    abilities: { STR: 14, DEX: 12, CON: 14, INT: 10, WIS: 10, CHA: 10 },
    proficiencyBonus: 2,
    resources: { hp: { cur: 12, max: 12 }, ac: 14, speed: 30 },
    saveProficiencies: ['STR', 'CON'],
    skillProficiencies: ['运动', '察觉'],
    attacks: [{ name: '长剑', bonus: 4, damage: '1d8+2' }],
    spellSlots: {},
    background: '',
    inventory: [
      { name: '冒险者背包', qty: 1 },
      { name: '口粮', qty: 5 },
    ],
    status: [],
  };
}

export function createSheet(ruleset: Ruleset, name: string): CharacterSheet {
  return ruleset === 'coc7e' ? createCocSheet(name) : createDndSheet(name);
}

/** 校验导入的角色卡 JSON，返回错误信息或 null */
export function validateSheet(data: unknown, ruleset: Ruleset): string | null {
  if (typeof data !== 'object' || data === null) return '角色卡必须是 JSON 对象';
  const sheet = data as Partial<CharacterSheet>;
  if (sheet.ruleset !== ruleset) return `角色卡规则(${String(sheet.ruleset)})与房间规则(${ruleset})不符`;
  if (typeof sheet.name !== 'string' || !sheet.name.trim()) return '角色卡缺少姓名';
  if (ruleset === 'coc7e') {
    const s = sheet as Partial<CocSheet>;
    if (typeof s.attributes !== 'object' || s.attributes === null) return '缺少 attributes';
    if (typeof s.skills !== 'object' || s.skills === null) return '缺少 skills';
    if (typeof s.resources !== 'object' || s.resources === null) return '缺少 resources';
  } else {
    const s = sheet as Partial<DndSheet>;
    if (typeof s.abilities !== 'object' || s.abilities === null) return '缺少 abilities';
    if (typeof s.resources !== 'object' || s.resources === null) return '缺少 resources';
  }
  return null;
}
