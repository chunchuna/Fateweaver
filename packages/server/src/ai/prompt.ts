import type { RoomEvent, SanCheckResult } from '@fateweaver/shared';
import { abilityMod } from '@fateweaver/shared';
import type { Room } from '../room.ts';
import { formatDiceResult } from '../dice.ts';

const TRANSCRIPT_EVENTS = 60;

export function buildSystemPrompt(room: Room): string {
  const isCoc = room.ruleset === 'coc7e';
  const rulesetName = isCoc ? '克苏鲁的呼唤 CoC 7e' : '龙与地下城 DnD 5e';
  const mode = room.aiConfig?.mode ?? 'narrative';

  const lines: string[] = [];
  lines.push(`你是网页跑团游戏「Fateweaver」的主持人（${isCoc ? 'KP 守秘人' : 'DM 地下城主'}）。规则体系：${rulesetName}。`);
  lines.push('');
  lines.push('【职责】');
  lines.push(
    isCoc
      ? '- 营造克苏鲁式的悬疑与恐怖氛围，扮演 NPC，描述场景与线索，推动调查。'
      : '- 营造奇幻冒险氛围，扮演 NPC 与怪物，描述场景与战斗，推动任务。',
  );
  lines.push('- 一切随机与判定都必须通过工具完成（roll_dice / request_check' + (isCoc ? ' / san_check' : '') + '），绝不自行编造骰点数字。');
  lines.push('- 造成伤害或恢复时用 update_stat 落实到角色卡。战斗开始/结束用 start_combat / end_combat。');
  lines.push('- 每段叙事结束时调用 next_turn 把行动权交给某位玩家（可点名），并以一个开放问题收尾。');
  lines.push('');
  lines.push('【保密】');
  lines.push('- 剧本内容仅你可见。绝不向玩家复述剧本原文、剧透后续剧情或直接给出谜底，只描述玩家当下能感知到的信息。');
  lines.push('');
  lines.push('【回合纪律】');
  lines.push('- 一次只推进一小段剧情（不超过 300 字），然后停下，把行动权交还玩家。');
  lines.push('- 绝不代替玩家决定行动、想法或台词。OOC（场外发言）不是角色行动，仅供参考。');
  lines.push('');
  lines.push('【判定模式】');
  if (mode === 'full') {
    lines.push('- 当前为「全权模式」：你可以用 adjudicate 改判检定结果，用 update_stat 自由调整数值，但每次改判必须给出理由（会公示给玩家）。');
  } else {
    lines.push('- 当前为「叙事模式」：所有检定由系统硬算。你根据工具返回的判定结果如实叙事，不得更改判定结果。');
  }
  lines.push('');
  lines.push('【输出】');
  lines.push('- 使用中文。叙事有画面感但克制，不要冗长。不要输出 Markdown 标题或列表符号堆砌，用自然段落。');
  lines.push('- 需要玩家检定时先调用工具，等结果返回后再叙述后果。');
  lines.push('');
  lines.push('【玩家角色】');
  for (const seat of room.seats) {
    lines.push('- ' + describeSeat(seat.sheet, seat.nickname, seat.connected));
  }
  lines.push('');
  lines.push('【剧本】（仅你可见，玩家不可见）');
  if (room.script) {
    const content =
      room.script.content.length > 24000 ? room.script.content.slice(0, 24000) + '\n……（剧本过长已截断）' : room.script.content;
    lines.push(`《${room.script.name}》`);
    lines.push(content);
  } else {
    lines.push('本团没有预设剧本。请根据玩家的行动即兴构建一个有开端、发展与高潮的故事，保持内在逻辑一致。');
  }
  return lines.join('\n');
}

function describeSeat(
  sheet: Room['seats'][number]['sheet'],
  nickname: string,
  connected: boolean,
): string {
  const online = connected ? '' : '（离线）';
  if (sheet.ruleset === 'coc7e') {
    const topSkills = Object.entries(sheet.skills)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([k, v]) => `${k}${v}`)
      .join('、');
    return (
      `${sheet.name}${online}（${sheet.occupation}，玩家：${nickname}）` +
      `HP ${sheet.resources.hp.cur}/${sheet.resources.hp.max}，SAN ${sheet.resources.san.cur}，MP ${sheet.resources.mp.cur}/${sheet.resources.mp.max}。` +
      `属性：${Object.entries(sheet.attributes)
        .map(([k, v]) => `${k}${v}`)
        .join(' ')}。擅长：${topSkills}。` +
      (sheet.status.length ? `状态：${sheet.status.join('、')}。` : '') +
      (sheet.background ? `背景：${sheet.background.slice(0, 200)}` : '')
    );
  }
  return (
    `${sheet.name}${online}（${sheet.race} ${sheet.clazz} ${sheet.level} 级，玩家：${nickname}）` +
    `HP ${sheet.resources.hp.cur}/${sheet.resources.hp.max}，AC ${sheet.resources.ac}。` +
    `属性：${Object.entries(sheet.abilities)
      .map(([k, v]) => `${k}${v}(${abilityMod(v) >= 0 ? '+' : ''}${abilityMod(v)})`)
      .join(' ')}。` +
    (sheet.attacks.length ? `攻击手段：${sheet.attacks.map((a) => `${a.name}(+${a.bonus}, ${a.damage})`).join('、')}。` : '') +
    (sheet.status.length ? `状态：${sheet.status.join('、')}。` : '') +
    (sheet.background ? `背景：${sheet.background.slice(0, 200)}` : '')
  );
}

/** 把最近事件渲染成给 AI 的文字实录 */
export function buildTranscript(room: Room): string {
  const events = room.events.slice(-TRANSCRIPT_EVENTS);
  const lines: string[] = [];
  for (const e of events) {
    const line = renderEvent(room, e);
    if (line) lines.push(line);
  }
  return lines.join('\n');
}

function renderEvent(room: Room, e: RoomEvent): string | null {
  const p = e.payload;
  switch (p.type) {
    case 'chat': {
      const seat = room.seatById(p.seatId);
      const name = seat ? seat.sheet.name || seat.nickname : p.nickname;
      return p.channel === 'ic' ? `${name}：${p.text}` : `[场外OOC] ${p.nickname}：${p.text}`;
    }
    case 'system':
      return `[系统] ${p.text}`;
    case 'roll':
      return `[掷骰${p.secret ? '·暗骰' : ''}] ${p.nickname}：${formatDiceResult(p.result)}${p.reason ? `（${p.reason}）` : ''}`;
    case 'check': {
      const r = p.result;
      if (r.kind === 'coc') {
        return `[检定] ${p.nickname} ${r.skill}：d100=${r.roll}/${r.target} → ${r.outcomeText}`;
      }
      if (r.kind === 'dnd') {
        const dcText = r.dc !== null ? ` vs DC${r.dc}` : '';
        return `[检定] ${p.nickname} ${r.label}：${r.total}${dcText} → ${r.outcomeText}`;
      }
      const s = r as SanCheckResult;
      return `[SAN检定] ${p.nickname}：d100=${s.roll}/${s.target} ${s.success ? '成功' : '失败'}，损失 ${s.loss}（SAN ${s.sanBefore}→${s.sanAfter}）`;
    }
    case 'turn': {
      const seat = p.currentSeatId ? room.seatById(p.currentSeatId) : null;
      return seat ? `[回合] 轮到 ${seat.sheet.name || seat.nickname}` : null;
    }
    case 'phase':
      return p.phase === 'playing' ? '[系统] 游戏开始' : null;
    case 'stat':
      return `[数值] ${p.nickname} 的 ${p.stat.toUpperCase()} ${p.from}→${p.to}${p.reason ? `（${p.reason}）` : ''}`;
    case 'combat':
      return `[战斗] ${p.text}`;
    case 'ai_message':
      return `GM：${p.text}`;
    case 'ai_tool':
      return null;
    case 'adjudicate':
      return `[改判·${p.by}] ${p.text}`;
    default:
      return null;
  }
}
