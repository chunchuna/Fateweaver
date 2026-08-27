import type { Room } from '../room.ts';
import type { ToolSpec } from './transport.ts';
import { formatDiceResult, rollFormula } from '../dice.ts';
import { cocCheck, cocFindTarget, sanCheck } from '../rules/coc.ts';
import { dndCheck, dndFindModifier } from '../rules/dnd.ts';

export function buildToolSpecs(room: Room): ToolSpec[] {
  const isCoc = room.ruleset === 'coc7e';
  const specs: ToolSpec[] = [
    {
      type: 'function',
      function: {
        name: 'roll_dice',
        description: '掷任意骰子（如 3d6、1d100、2d20kh1、1d8+2）。用于伤害、随机事件等无固定目标值的场合。',
        parameters: {
          type: 'object',
          properties: {
            formula: { type: 'string', description: '骰子公式，如 1d100、3d6+2、2d20kh1' },
            reason: { type: 'string', description: '掷骰原因（给玩家看）' },
            secret: { type: 'boolean', description: '是否暗骰（结果只有 GM 可见）' },
          },
          required: ['formula'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'request_check',
        description: isCoc
          ? '对某位玩家角色发起 CoC 7e 技能/属性检定（d100，系统自动读取角色卡目标值并判定成功等级）。'
          : '对某位玩家角色发起 DnD 5e d20 检定（技能/属性/豁免/攻击，系统自动读取角色卡调整值）。',
        parameters: {
          type: 'object',
          properties: {
            character: { type: 'string', description: '角色名（角色卡姓名）' },
            skill: {
              type: 'string',
              description: isCoc ? '技能或属性名，如 侦查、聆听、图书馆使用、力量' : '技能/属性/豁免名，如 察觉、运动、敏捷豁免',
            },
            ...(isCoc
              ? {
                  bonus_dice: { type: 'integer', description: '奖励骰数量（0-2）' },
                  penalty_dice: { type: 'integer', description: '惩罚骰数量（0-2）' },
                }
              : {
                  advantage: { type: 'string', enum: ['none', 'adv', 'dis'], description: '优势/劣势' },
                  dc: { type: 'integer', description: '难度等级 DC' },
                }),
            reason: { type: 'string', description: '检定原因' },
          },
          required: ['character', 'skill'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'next_turn',
        description: '把行动权交给下一位玩家。可点名指定角色，不指定则按座次轮转。每次叙事结束后都应调用。',
        parameters: {
          type: 'object',
          properties: {
            character: { type: 'string', description: '点名的角色名（可选）' },
            reason: { type: 'string', description: '提示语，如"轮到你了，你要怎么做？"' },
          },
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'start_combat',
        description: '进入战斗，系统自动为所有玩家角色掷先攻并排序。',
        parameters: { type: 'object', properties: {} },
      },
    },
    {
      type: 'function',
      function: {
        name: 'end_combat',
        description: '结束战斗，清空先攻面板。',
        parameters: { type: 'object', properties: {} },
      },
    },
    {
      type: 'function',
      function: {
        name: 'update_stat',
        description: '修改玩家角色的资源数值（hp/mp' + (isCoc ? '/san' : '') + '），用于伤害、恢复等规则后果。',
        parameters: {
          type: 'object',
          properties: {
            character: { type: 'string', description: '角色名' },
            stat: { type: 'string', description: isCoc ? 'hp | san | mp' : 'hp' },
            delta: { type: 'integer', description: '变化量（负数为损失，如 -3）' },
            reason: { type: 'string', description: '原因' },
          },
          required: ['character', 'stat', 'delta'],
        },
      },
    },
  ];

  if (isCoc) {
    specs.push({
      type: 'function',
      function: {
        name: 'san_check',
        description: '对玩家角色发起理智（SAN）检定，系统自动掷 d100、计算损失并扣除 SAN 值。',
        parameters: {
          type: 'object',
          properties: {
            character: { type: 'string', description: '角色名' },
            loss: { type: 'string', description: '损失公式"成功/失败"，如 1/1d6、0/1d4、1d4/1d10' },
            reason: { type: 'string', description: '引发 SAN 检定的原因' },
          },
          required: ['character', 'loss'],
        },
      },
    });
  }

  if (room.aiConfig?.mode === 'full') {
    specs.push({
      type: 'function',
      function: {
        name: 'adjudicate',
        description: '【全权模式】覆盖/改判一次判定结果，或做出规则之外的裁决。必须给出理由，会公示给所有玩家。',
        parameters: {
          type: 'object',
          properties: {
            character: { type: 'string', description: '涉及的角色名（可选）' },
            ruling: { type: 'string', description: '改判内容，如"本次侦查检定改为成功"' },
            reason: { type: 'string', description: '改判理由' },
          },
          required: ['ruling', 'reason'],
        },
      },
    });
  }

  return specs;
}

interface ToolArgs {
  formula?: string;
  reason?: string;
  secret?: boolean;
  character?: string;
  skill?: string;
  bonus_dice?: number;
  penalty_dice?: number;
  advantage?: 'none' | 'adv' | 'dis';
  dc?: number;
  loss?: string;
  stat?: string;
  delta?: number;
  ruling?: string;
}

/** 执行 AI 工具调用，返回给模型的结果文本 */
export function executeTool(room: Room, name: string, rawArgs: string): string {
  let args: ToolArgs;
  try {
    args = rawArgs.trim() ? (JSON.parse(rawArgs) as ToolArgs) : {};
  } catch {
    return `错误：工具参数不是有效 JSON：${rawArgs.slice(0, 200)}`;
  }
  try {
    const result = executeToolInner(room, name, args);
    room.addToolLog(name, args, result);
    return result;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    room.addToolLog(name, args, `错误：${msg}`);
    return `错误：${msg}`;
  }
}

function executeToolInner(room: Room, name: string, args: ToolArgs): string {
  switch (name) {
    case 'roll_dice': {
      if (!args.formula) return '错误：缺少 formula';
      const result = rollFormula(args.formula);
      room.pushEvent({
        type: 'roll',
        seatId: null,
        nickname: 'GM',
        result,
        reason: args.reason ?? '',
        secret: !!args.secret,
      });
      return `掷骰结果：${formatDiceResult(result)}`;
    }

    case 'request_check': {
      const seat = args.character ? room.seatByName(args.character) : undefined;
      if (!seat) return `错误：找不到角色"${args.character ?? ''}"。在场角色：${room.seats.map((s) => s.sheet.name).join('、')}。若目标是 NPC，请改用 roll_dice。`;
      if (!args.skill) return '错误：缺少 skill';
      if (seat.sheet.ruleset === 'coc7e') {
        const target = cocFindTarget(seat.sheet, args.skill);
        if (!target) return `错误：角色卡上找不到技能/属性"${args.skill}"`;
        const result = cocCheck(target.label, target.value, args.bonus_dice ?? 0, args.penalty_dice ?? 0);
        room.pushEvent({
          type: 'check',
          seatId: seat.id,
          nickname: seat.sheet.name || seat.nickname,
          result,
          reason: args.reason ?? '',
        });
        return `${seat.sheet.name} 的${target.label}检定：d100=${result.roll}，目标值 ${target.value}，结果【${result.outcomeText}】`;
      } else {
        const found = dndFindModifier(seat.sheet, args.skill);
        if (!found) return `错误：无法解析检定"${args.skill}"`;
        const result = dndCheck(found.label, found.modifier, args.dc ?? null, args.advantage ?? 'none');
        room.pushEvent({
          type: 'check',
          seatId: seat.id,
          nickname: seat.sheet.name || seat.nickname,
          result,
          reason: args.reason ?? '',
        });
        const dcText = result.dc !== null ? `，DC ${result.dc}` : '';
        return `${seat.sheet.name} 的${found.label}：d20=${result.pickedRoll}${result.modifier >= 0 ? '+' : ''}${result.modifier}=${result.total}${dcText}，结果【${result.outcomeText}】`;
      }
    }

    case 'san_check': {
      const seat = args.character ? room.seatByName(args.character) : undefined;
      if (!seat) return `错误：找不到角色"${args.character ?? ''}"`;
      if (seat.sheet.ruleset !== 'coc7e') return '错误：SAN 检定仅适用于 CoC 7e';
      const result = sanCheck(seat.sheet.resources.san.cur, args.loss ?? '1/1d4');
      room.pushEvent({
        type: 'check',
        seatId: seat.id,
        nickname: seat.sheet.name || seat.nickname,
        result,
        reason: args.reason ?? '',
      });
      if (result.loss > 0) {
        room.setStat(seat.id, 'san', result.sanAfter, args.reason || 'SAN 检定损失', 'AI');
      }
      return `${seat.sheet.name} 的 SAN 检定：d100=${result.roll}/${result.target}，${result.success ? '成功' : '失败'}，损失 ${result.loss} 点理智（${result.sanBefore} → ${result.sanAfter}）`;
    }

    case 'next_turn': {
      const seat = args.character ? room.seatByName(args.character) : undefined;
      room.nextTurn(seat?.id ?? null, args.reason ?? '');
      const current = room.seatById(room.currentTurnSeatId() ?? '');
      return current ? `现在轮到 ${current.sheet.name || current.nickname} 行动` : '回合已推进';
    }

    case 'start_combat': {
      room.startCombat();
      const order = room.combat?.initiative.map((e) => `${e.name}(${e.value})`).join(' → ') ?? '';
      return `战斗开始，先攻顺序：${order}`;
    }

    case 'end_combat': {
      room.endCombat();
      return '战斗已结束';
    }

    case 'update_stat': {
      const seat = args.character ? room.seatByName(args.character) : undefined;
      if (!seat) return `错误：找不到角色"${args.character ?? ''}"`;
      if (!args.stat || typeof args.delta !== 'number') return '错误：缺少 stat 或 delta';
      const resources = seat.sheet.resources as Record<string, { cur: number; max: number }>;
      const bar = resources[args.stat.toLowerCase()];
      if (!bar || typeof bar !== 'object' || !('cur' in bar)) return `错误：未知资源 "${args.stat}"`;
      const newValue = bar.cur + args.delta;
      const err = room.setStat(seat.id, args.stat, newValue, args.reason ?? 'AI 调整', 'AI');
      if (err) return `错误：${err}`;
      const updated = resources[args.stat.toLowerCase()];
      return `${seat.sheet.name} 的 ${args.stat.toUpperCase()} 变为 ${updated.cur}/${updated.max}`;
    }

    case 'adjudicate': {
      if (room.aiConfig?.mode !== 'full') return '错误：当前为叙事模式，AI 无改判权限。请遵循系统判定结果叙事。';
      if (!args.ruling) return '错误：缺少 ruling';
      const seat = args.character ? room.seatByName(args.character) : undefined;
      room.pushEvent({
        type: 'adjudicate',
        seatId: seat?.id ?? null,
        nickname: seat ? seat.sheet.name || seat.nickname : '',
        text: `${args.ruling}${args.reason ? `（理由：${args.reason}）` : ''}`,
        by: 'AI',
      });
      return `改判已生效并公示：${args.ruling}`;
    }

    default:
      return `错误：未知工具 "${name}"`;
  }
}
