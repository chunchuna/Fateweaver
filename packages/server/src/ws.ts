import type { WebSocket } from 'ws';
import type { ClientMessage, ServerMessage } from '@fateweaver/shared';
import { validateSheet } from '@fateweaver/shared';
import { formatDiceResult, rollFormula, DiceError } from './dice.ts';
import { cocCheck, cocFindTarget, sanCheck } from './rules/coc.ts';
import { dndCheck, dndFindModifier } from './rules/dnd.ts';
import { runAiGm, scheduleAutoAi, testAi } from './ai/gm.ts';
import { createRoom, getRoom } from './roomManager.ts';
import type { Room, RoomConn } from './room.ts';

interface SocketState {
  room: Room | null;
  seatId: string | null;
  conn: RoomConn | null;
  alive: boolean;
}

const states = new WeakMap<WebSocket, SocketState>();

function send(socket: WebSocket, msg: ServerMessage): void {
  if (socket.readyState === socket.OPEN) {
    socket.send(JSON.stringify(msg));
  }
}

function sendError(socket: WebSocket, code: string, message: string): void {
  send(socket, { t: 'error', code, message });
}

export function handleConnection(socket: WebSocket): void {
  const state: SocketState = { room: null, seatId: null, conn: null, alive: true };
  states.set(socket, state);

  socket.on('pong', () => {
    state.alive = true;
  });

  socket.on('message', (raw) => {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(String(raw)) as ClientMessage;
    } catch {
      sendError(socket, 'bad_json', '消息不是有效 JSON');
      return;
    }
    try {
      handleMessage(socket, state, msg);
    } catch (err) {
      console.error('处理消息出错:', err);
      sendError(socket, 'internal', err instanceof Error ? err.message : '服务器内部错误');
    }
  });

  socket.on('close', () => {
    detach(state);
  });
  socket.on('error', () => {
    detach(state);
  });
}

function detach(state: SocketState): void {
  if (state.room && state.conn) {
    state.room.detachConn(state.conn);
  }
  state.room = null;
  state.seatId = null;
  state.conn = null;
}

export function heartbeat(socket: WebSocket): void {
  const state = states.get(socket);
  if (!state) return;
  if (!state.alive) {
    socket.terminate();
    return;
  }
  state.alive = false;
  socket.ping();
}

function handleMessage(socket: WebSocket, state: SocketState, msg: ClientMessage): void {
  // ---- 无需已入房的消息 ----
  switch (msg.t) {
    case 'ping':
      send(socket, { t: 'pong' });
      return;
    case 'create_room': {
      if (!msg.identity?.id || !msg.identity?.nickname?.trim()) {
        sendError(socket, 'bad_identity', '身份信息不完整');
        return;
      }
      if (msg.ruleset !== 'coc7e' && msg.ruleset !== 'dnd5e') {
        sendError(socket, 'bad_ruleset', '未知规则体系');
        return;
      }
      const room = createRoom(msg.ruleset, !!msg.solo);
      if (msg.solo) {
        room.phase = 'playing';
        room.prevPhase = 'playing';
      }
      enterRoom(socket, state, room, msg.identity, undefined);
      if (msg.solo) {
        room.pushEvent({ type: 'system', text: '单人模式已开团。在 GM 面板配置 AI 后即可开始冒险。' });
      }
      return;
    }
    case 'join_room': {
      if (!msg.identity?.id || !msg.identity?.nickname?.trim()) {
        sendError(socket, 'bad_identity', '身份信息不完整');
        return;
      }
      const room = getRoom(String(msg.code).trim());
      if (!room) {
        sendError(socket, 'room_not_found', '房间不存在或已过期');
        return;
      }
      enterRoom(socket, state, room, msg.identity, msg.seatToken);
      return;
    }
    default:
      break;
  }

  const room = state.room;
  const seatId = state.seatId;
  if (!room || !seatId) {
    sendError(socket, 'not_in_room', '尚未加入房间');
    return;
  }
  const seat = room.seatById(seatId);
  if (!seat) {
    sendError(socket, 'no_seat', '座位不存在');
    return;
  }
  const isHost = room.isHostSeat(seatId);
  const requireHost = (): boolean => {
    if (!isHost) sendError(socket, 'forbidden', '只有房主可以执行此操作');
    return isHost;
  };

  switch (msg.t) {
    case 'leave_room':
      detach(state);
      return;

    case 'chat': {
      const text = String(msg.text ?? '').trim();
      if (!text) return;
      if (text.length > 4000) {
        sendError(socket, 'too_long', '发言过长');
        return;
      }
      if (msg.channel === 'ic' && !room.canSpeakIC(seatId)) {
        const current = room.seatById(room.currentTurnSeatId() ?? '');
        sendError(
          socket,
          'not_your_turn',
          `现在是 ${current ? current.sheet.name || current.nickname : '别人'} 的回合，请等待轮到你（OOC 频道不受限制）`,
        );
        return;
      }
      room.pushEvent({
        type: 'chat',
        seatId,
        nickname: msg.channel === 'ic' ? seat.sheet.name || seat.nickname : seat.nickname,
        channel: msg.channel === 'ooc' ? 'ooc' : 'ic',
        text,
      });
      if (msg.channel === 'ic') {
        if (room.aiConfig?.autoTrigger) {
          scheduleAutoAi(room);
        } else if (
          // 无 AI 自动叙事时：当前回合玩家 IC 发言后按座次自动轮转
          room.phase === 'playing' &&
          room.turn.enabled &&
          room.currentTurnSeatId() === seatId &&
          room.turn.order.length > 1
        ) {
          room.nextTurn(null, '');
        }
      }
      return;
    }

    case 'roll': {
      try {
        const result = rollFormula(String(msg.formula ?? ''));
        room.pushEvent({
          type: 'roll',
          seatId,
          nickname: seat.sheet.name || seat.nickname,
          result,
          reason: String(msg.reason ?? '').slice(0, 100),
          secret: !!msg.secret,
        });
      } catch (err) {
        sendError(socket, 'bad_formula', err instanceof DiceError ? err.message : '骰子公式无效');
      }
      return;
    }

    case 'check': {
      const skill = String(msg.skill ?? '').trim();
      if (!skill) return;
      if (seat.sheet.ruleset === 'coc7e') {
        const target = cocFindTarget(seat.sheet, skill);
        if (!target) {
          sendError(socket, 'no_skill', `角色卡上找不到"${skill}"`);
          return;
        }
        const result = cocCheck(target.label, target.value, msg.bonusDice ?? 0, msg.penaltyDice ?? 0);
        room.pushEvent({
          type: 'check',
          seatId,
          nickname: seat.sheet.name || seat.nickname,
          result,
          reason: '',
        });
      } else {
        const found = dndFindModifier(seat.sheet, skill);
        if (!found) {
          sendError(socket, 'no_skill', `无法解析检定"${skill}"`);
          return;
        }
        const result = dndCheck(found.label, found.modifier, msg.dc ?? null, msg.advantage ?? 'none');
        room.pushEvent({
          type: 'check',
          seatId,
          nickname: seat.sheet.name || seat.nickname,
          result,
          reason: '',
        });
      }
      return;
    }

    case 'san_check': {
      if (seat.sheet.ruleset !== 'coc7e') {
        sendError(socket, 'wrong_ruleset', 'SAN 检定仅适用于 CoC 7e');
        return;
      }
      const result = sanCheck(seat.sheet.resources.san.cur, String(msg.lossFormula ?? '1/1d4'));
      room.pushEvent({
        type: 'check',
        seatId,
        nickname: seat.sheet.name || seat.nickname,
        result,
        reason: '',
      });
      if (result.loss > 0) {
        room.setStat(seatId, 'san', result.sanAfter, 'SAN 检定损失', 'system');
      }
      return;
    }

    case 'sheet_update': {
      const targetSeat = room.seatById(msg.seatId);
      if (!targetSeat) {
        sendError(socket, 'no_seat', '目标座位不存在');
        return;
      }
      if (targetSeat.id !== seatId && !isHost) {
        sendError(socket, 'forbidden', '只能修改自己的角色卡（房主可修改所有卡）');
        return;
      }
      const validationError = validateSheet(msg.sheet, room.ruleset);
      if (validationError) {
        sendError(socket, 'bad_sheet', validationError);
        return;
      }
      const err = room.updateSheet(targetSeat.id, msg.sheet);
      if (err) sendError(socket, 'bad_sheet', err);
      return;
    }

    case 'stat_set': {
      const targetSeat = room.seatById(msg.seatId);
      if (!targetSeat) return;
      if (targetSeat.id !== seatId && !isHost) {
        sendError(socket, 'forbidden', '只能修改自己的数值（房主可修改所有人）');
        return;
      }
      const err = room.setStat(
        targetSeat.id,
        String(msg.stat),
        Number(msg.value),
        String(msg.reason ?? '').slice(0, 100),
        isHost && targetSeat.id !== seatId ? 'host' : 'player',
      );
      if (err) sendError(socket, 'bad_stat', err);
      return;
    }

    case 'phase_set': {
      if (!requireHost()) return;
      if (msg.phase === 'playing') {
        room.setPhase('playing', '游戏开始！祝冒险愉快。');
      } else if (msg.phase === 'lobby') {
        room.setPhase('lobby', '游戏暂停，回到筹备阶段。');
      }
      return;
    }

    case 'turn_toggle': {
      if (!requireHost()) return;
      room.turn.enabled = !!msg.enabled;
      room.broadcastAll({ t: 'turn', turn: room.turn });
      room.pushEvent({ type: 'system', text: msg.enabled ? '已开启严格轮流发言' : '已关闭严格轮流发言（自由发言）' });
      return;
    }

    case 'turn_next': {
      if (!requireHost()) return;
      room.nextTurn(null, '房主推进回合');
      return;
    }

    case 'turn_set': {
      if (!requireHost()) return;
      room.nextTurn(String(msg.seatId), '房主点名');
      return;
    }

    case 'combat_start': {
      if (!requireHost()) return;
      room.startCombat();
      return;
    }

    case 'combat_end': {
      if (!requireHost()) return;
      room.endCombat();
      return;
    }

    case 'initiative_add': {
      if (!requireHost()) return;
      const name = String(msg.name ?? '').trim();
      if (!name) return;
      room.addInitiative(name.slice(0, 30), Number(msg.value) || 0);
      return;
    }

    case 'ai_config_set': {
      if (!requireHost()) return;
      const err = room.setAiConfig(msg.config);
      if (err) sendError(socket, 'bad_ai_config', err);
      return;
    }

    case 'ai_test': {
      if (!requireHost()) return;
      void testAi(room).then((result) => {
        send(socket, { t: 'ai_test_result', ok: result.ok, message: result.message });
      });
      return;
    }

    case 'ai_trigger': {
      if (!requireHost()) return;
      if (room.aiBusy) {
        sendError(socket, 'ai_busy', 'AI 正在叙事中');
        return;
      }
      void runAiGm(room, String(msg.instruction ?? '').slice(0, 2000), false);
      return;
    }

    case 'ai_stop': {
      if (!requireHost()) return;
      room.aiAbort?.abort();
      return;
    }

    case 'gm_say': {
      if (!requireHost()) return;
      const text = String(msg.text ?? '').trim();
      if (!text) return;
      room.pushEvent({ type: 'ai_message', runId: `host-${Date.now()}`, text: `【房主接管】${text}` });
      return;
    }

    case 'script_set': {
      if (!requireHost()) return;
      const content = String(msg.content ?? '');
      if (content.length > 500_000) {
        sendError(socket, 'too_long', '剧本过大（上限 500KB 文本）');
        return;
      }
      room.script = { name: String(msg.name ?? '未命名剧本').slice(0, 100), content };
      room.markDirty();
      room.broadcast((sid) => ({
        t: 'script_info',
        script: { name: room.script!.name, size: content.length },
        scriptContent: room.isHostSeat(sid) ? content : null,
      }));
      room.pushEvent({ type: 'system', text: `房主导入了剧本《${room.script.name}》（仅 AI 与房主可见）` });
      return;
    }

    case 'script_clear': {
      if (!requireHost()) return;
      room.script = null;
      room.markDirty();
      room.broadcastAll({ t: 'script_info', script: null, scriptContent: null });
      room.pushEvent({ type: 'system', text: '房主移除了剧本，进入即兴模式' });
      return;
    }

    // ---- 地图 ----
    case 'map_scene_add': {
      if (!requireHost()) return;
      const id = Math.random().toString(36).slice(2, 10);
      room.map.scenes.push({
        id,
        name: String(msg.name ?? '新场景').slice(0, 50),
        cols: Math.max(4, Math.min(60, Number(msg.cols) || 24)),
        rows: Math.max(4, Math.min(60, Number(msg.rows) || 16)),
        tokens: [],
      });
      room.map.activeSceneId = id;
      room.broadcastAll({ t: 'map', map: room.map });
      room.markDirty();
      return;
    }

    case 'map_scene_switch': {
      if (!requireHost()) return;
      if (room.map.scenes.some((s) => s.id === msg.sceneId)) {
        room.map.activeSceneId = msg.sceneId;
        room.broadcastAll({ t: 'map', map: room.map });
        room.markDirty();
      }
      return;
    }

    case 'map_scene_remove': {
      if (!requireHost()) return;
      if (room.map.scenes.length <= 1) return;
      room.map.scenes = room.map.scenes.filter((s) => s.id !== msg.sceneId);
      if (room.map.activeSceneId === msg.sceneId) {
        room.map.activeSceneId = room.map.scenes[0].id;
      }
      room.broadcastAll({ t: 'map', map: room.map });
      room.markDirty();
      return;
    }

    case 'map_token_add': {
      if (!requireHost()) return;
      const scene = room.map.scenes.find((s) => s.id === msg.sceneId);
      if (!scene) return;
      scene.tokens.push({
        id: Math.random().toString(36).slice(2, 10),
        label: String(msg.label ?? '?').slice(0, 20),
        color: /^#[0-9a-fA-F]{6}$/.test(String(msg.color)) ? msg.color : '#e05555',
        x: Math.max(0, Math.min(scene.cols - 1, Math.round(Number(msg.x) || 0))),
        y: Math.max(0, Math.min(scene.rows - 1, Math.round(Number(msg.y) || 0))),
        size: 1,
      });
      room.broadcastAll({ t: 'map', map: room.map });
      room.markDirty();
      return;
    }

    case 'map_token_move': {
      const scene = room.map.scenes.find((s) => s.id === msg.sceneId);
      const token = scene?.tokens.find((t) => t.id === msg.tokenId);
      if (!scene || !token) return;
      token.x = Math.max(0, Math.min(scene.cols - 1, Math.round(Number(msg.x) || 0)));
      token.y = Math.max(0, Math.min(scene.rows - 1, Math.round(Number(msg.y) || 0)));
      room.broadcastAll({ t: 'map', map: room.map });
      room.markDirty();
      return;
    }

    case 'map_token_remove': {
      if (!requireHost()) return;
      const scene = room.map.scenes.find((s) => s.id === msg.sceneId);
      if (!scene) return;
      scene.tokens = scene.tokens.filter((t) => t.id !== msg.tokenId);
      room.broadcastAll({ t: 'map', map: room.map });
      room.markDirty();
      return;
    }

    // ---- 桥接回传（仅房主浏览器） ----
    case 'bridge_chunk': {
      if (!isHost) return;
      room.bridgePending.get(msg.requestId)?.onChunk(String(msg.data ?? ''));
      return;
    }
    case 'bridge_end': {
      if (!isHost) return;
      room.bridgePending.get(msg.requestId)?.onEnd(Number(msg.status) || 200);
      return;
    }
    case 'bridge_error': {
      if (!isHost) return;
      room.bridgePending.get(msg.requestId)?.onError(String(msg.error ?? '桥接失败'));
      return;
    }

    default:
      sendError(socket, 'unknown', `未知消息类型`);
  }
}

function enterRoom(
  socket: WebSocket,
  state: SocketState,
  room: Room,
  identity: { id: string; nickname: string },
  seatToken: string | undefined,
): void {
  // 如已在其他房间，先脱离
  detach(state);
  const seat = room.join(
    { id: String(identity.id).slice(0, 64), nickname: String(identity.nickname).trim().slice(0, 24) },
    seatToken,
  );
  const conn: RoomConn = {
    seatId: seat.id,
    send: (m) => send(socket, m),
    close: () => socket.close(),
  };
  room.attachConn(conn);
  state.room = room;
  state.seatId = seat.id;
  state.conn = conn;
  send(socket, { t: 'room_state', seatToken: seat.token, seatId: seat.id, snapshot: room.snapshotFor(seat.id) });
  room.broadcastSeats();
}
