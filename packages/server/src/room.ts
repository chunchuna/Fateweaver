import { nanoid } from 'nanoid';
import type {
  AiConfigInput,
  AiConfigPublic,
  AiMode,
  AiProvider,
  AiConnection,
  CharacterSheet,
  CombatState,
  MapState,
  RoomEvent,
  RoomEventPayload,
  RoomPhase,
  RoomSnapshot,
  Ruleset,
  Seat,
  ServerMessage,
  TurnState,
} from '@fateweaver/shared';
import { createSheet, isLocalEndpoint, recalcCocDerived } from '@fateweaver/shared';
import { encryptSecret, maskKey } from './crypto.ts';
import { saveRoomRow } from './db.ts';
import { dndInitiative } from './rules/dnd.ts';
import { defaultRng } from './dice.ts';

export interface AiConfigStored {
  provider: AiProvider;
  baseUrl: string;
  apiKeyEnc: string | null;
  apiKeyMasked: string;
  model: string;
  stream: boolean;
  mode: AiMode;
  autoTrigger: boolean;
  connection: AiConnection;
  disclaimerAccepted: boolean;
  temperature: number;
}

export interface SeatInternal extends Seat {
  token: string;
}

export interface ToolLogEntry {
  ts: number;
  tool: string;
  args: unknown;
  summary: string;
}

export interface RoomConn {
  seatId: string;
  send: (msg: ServerMessage) => void;
  close: () => void;
}

const MAX_EVENTS = 500;
const DORMANT_DELAY_MS = 5 * 60 * 1000;

export class Room {
  code: string;
  ruleset: Ruleset;
  phase: RoomPhase = 'lobby';
  prevPhase: RoomPhase = 'lobby';
  solo: boolean;
  hostSeatId = '';
  actingHostSeatId = '';
  seats: SeatInternal[] = [];
  turn: TurnState = { enabled: true, order: [], index: 0, round: 1 };
  combat: CombatState | null = null;
  events: RoomEvent[] = [];
  seq = 0;
  map: MapState;
  aiConfig: AiConfigStored | null = null;
  aiBusy = false;
  script: { name: string; content: string } | null = null;
  toolLog: ToolLogEntry[] = [];
  createdAt = Date.now();

  /** 运行时（不持久化） */
  conns = new Map<string, Set<RoomConn>>(); // seatId -> conns
  bridgePending = new Map<
    string,
    { onChunk: (data: string) => void; onEnd: (status: number) => void; onError: (err: string) => void }
  >();
  aiAbort: AbortController | null = null;
  aiRunCalledNextTurn = false;
  private dormantTimer: ReturnType<typeof setTimeout> | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  onEmpty: (() => void) | null = null;

  constructor(code: string, ruleset: Ruleset, solo: boolean) {
    this.code = code;
    this.ruleset = ruleset;
    this.solo = solo;
    const sceneId = nanoid(8);
    this.map = {
      scenes: [{ id: sceneId, name: '场景 1', cols: 24, rows: 16, tokens: [] }],
      activeSceneId: sceneId,
    };
    if (solo) this.turn.enabled = false;
  }

  // ============ 持久化 ============

  toJSON(): string {
    return JSON.stringify({
      v: 1,
      code: this.code,
      ruleset: this.ruleset,
      phase: this.phase,
      prevPhase: this.prevPhase,
      solo: this.solo,
      hostSeatId: this.hostSeatId,
      actingHostSeatId: this.actingHostSeatId,
      seats: this.seats,
      turn: this.turn,
      combat: this.combat,
      events: this.events.slice(-MAX_EVENTS),
      seq: this.seq,
      map: this.map,
      aiConfig: this.aiConfig,
      script: this.script,
      toolLog: this.toolLog.slice(-100),
      createdAt: this.createdAt,
    });
  }

  static fromJSON(data: string): Room {
    const o = JSON.parse(data);
    const room = new Room(o.code, o.ruleset, o.solo);
    room.phase = o.phase === 'playing' ? 'dormant' : o.phase;
    room.prevPhase = o.prevPhase ?? (o.phase === 'lobby' ? 'lobby' : 'playing');
    if (o.phase === 'playing') room.prevPhase = 'playing';
    room.hostSeatId = o.hostSeatId;
    room.actingHostSeatId = o.hostSeatId;
    room.seats = (o.seats as SeatInternal[]).map((s) => ({ ...s, connected: false }));
    room.turn = o.turn;
    room.combat = o.combat;
    room.events = o.events ?? [];
    room.seq = o.seq ?? 0;
    room.map = o.map;
    room.aiConfig = o.aiConfig ?? null;
    room.script = o.script ?? null;
    room.toolLog = o.toolLog ?? [];
    room.createdAt = o.createdAt ?? Date.now();
    return room;
  }

  markDirty(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.persist();
    }, 1500);
  }

  persist(): void {
    try {
      saveRoomRow(this.code, this.toJSON());
    } catch (err) {
      console.error(`[room ${this.code}] 持久化失败:`, err);
    }
  }

  // ============ 座位与连接 ============

  isHostSeat(seatId: string): boolean {
    return seatId === this.hostSeatId || seatId === this.actingHostSeatId;
  }

  seatById(seatId: string): SeatInternal | undefined {
    return this.seats.find((s) => s.id === seatId);
  }

  seatByName(name: string): SeatInternal | undefined {
    const trimmed = name.trim();
    return (
      this.seats.find((s) => s.sheet.name === trimmed) ??
      this.seats.find((s) => s.nickname === trimmed) ??
      this.seats.find((s) => s.sheet.name.includes(trimmed) || trimmed.includes(s.sheet.name))
    );
  }

  /**
   * 加入房间：优先按 seatToken 复位，其次按 playerId 复位（换端重连），否则新建座位。
   */
  join(identity: { id: string; nickname: string }, seatToken: string | undefined): SeatInternal {
    let seat = seatToken ? this.seats.find((s) => s.token === seatToken) : undefined;
    if (!seat) seat = this.seats.find((s) => s.playerId === identity.id);
    if (!seat) {
      seat = {
        id: nanoid(10),
        token: nanoid(24),
        playerId: identity.id,
        nickname: identity.nickname,
        connected: true,
        isHost: this.seats.length === 0,
        joinedAt: Date.now(),
        sheet: createSheet(this.ruleset, identity.nickname),
      };
      this.seats.push(seat);
      if (seat.isHost) {
        this.hostSeatId = seat.id;
        this.actingHostSeatId = seat.id;
      }
      this.rebuildTurnOrder();
      this.pushEvent({ type: 'system', text: `${seat.nickname} 加入了房间` });
    } else {
      seat.nickname = identity.nickname || seat.nickname;
      if (!seat.connected) {
        this.pushEvent({ type: 'system', text: `${seat.nickname} 重新连接` });
      }
    }
    seat.connected = true;
    if (this.dormantTimer) {
      clearTimeout(this.dormantTimer);
      this.dormantTimer = null;
    }
    if (this.phase === 'dormant') {
      this.setPhase(this.prevPhase === 'lobby' ? 'lobby' : 'playing', '房间从休眠中恢复');
    }
    this.recomputeActingHost();
    this.markDirty();
    return seat;
  }

  attachConn(conn: RoomConn): void {
    let set = this.conns.get(conn.seatId);
    if (!set) {
      set = new Set();
      this.conns.set(conn.seatId, set);
    }
    set.add(conn);
  }

  detachConn(conn: RoomConn): void {
    const set = this.conns.get(conn.seatId);
    if (set) {
      set.delete(conn);
      if (set.size === 0) this.conns.delete(conn.seatId);
    }
    const seat = this.seatById(conn.seatId);
    if (seat && !this.conns.has(conn.seatId)) {
      seat.connected = false;
      this.pushEvent({ type: 'system', text: `${seat.nickname} 断开连接` });
      this.recomputeActingHost();
      this.broadcastSeats();
      this.markDirty();
    }
    if (this.connectedCount() === 0) {
      this.persist();
      this.scheduleDormancy();
    }
  }

  connectedCount(): number {
    return this.seats.filter((s) => s.connected).length;
  }

  private scheduleDormancy(): void {
    if (this.dormantTimer) clearTimeout(this.dormantTimer);
    this.dormantTimer = setTimeout(() => {
      if (this.connectedCount() === 0) {
        if (this.phase !== 'dormant') {
          this.prevPhase = this.phase;
          this.phase = 'dormant';
          this.pushEvent({ type: 'phase', phase: 'dormant' });
        }
        this.persist();
        this.onEmpty?.();
      }
    }, DORMANT_DELAY_MS);
  }

  /** 房主掉线时，将代理房主移交给最早加入的在线玩家 */
  recomputeActingHost(): void {
    const host = this.seatById(this.hostSeatId);
    const prev = this.actingHostSeatId;
    if (host?.connected) {
      this.actingHostSeatId = this.hostSeatId;
    } else {
      const candidate = [...this.seats].filter((s) => s.connected).sort((a, b) => a.joinedAt - b.joinedAt)[0];
      this.actingHostSeatId = candidate ? candidate.id : this.hostSeatId;
    }
    if (prev !== this.actingHostSeatId) {
      const seat = this.seatById(this.actingHostSeatId);
      if (seat && this.actingHostSeatId !== this.hostSeatId) {
        this.pushEvent({ type: 'system', text: `房主暂时离线，${seat.nickname} 成为代理房主` });
      } else if (seat && this.actingHostSeatId === this.hostSeatId) {
        this.pushEvent({ type: 'system', text: `房主回来了，恢复房主权限` });
      }
    }
  }

  // ============ 事件与广播 ============

  pushEvent(payload: RoomEventPayload): RoomEvent {
    const event: RoomEvent = { seq: ++this.seq, ts: Date.now(), payload };
    this.events.push(event);
    if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    this.broadcast((seatId) => ({ t: 'event', event: this.filterEventForSeat(event, seatId) }));
    this.markDirty();
    return event;
  }

  /** 暗骰：仅掷骰者与（代理）房主可见结果 */
  filterEventForSeat(event: RoomEvent, seatId: string): RoomEvent {
    const p = event.payload;
    if (p.type === 'roll' && p.secret) {
      const canSee = p.seatId === seatId || this.isHostSeat(seatId) || p.seatId === null;
      if (!canSee) {
        return {
          ...event,
          payload: {
            ...p,
            hidden: true,
            result: { formula: '暗骰', parts: [], total: 0 },
          },
        };
      }
    }
    return event;
  }

  broadcast(make: (seatId: string) => ServerMessage | null): void {
    for (const [seatId, set] of this.conns) {
      const msg = make(seatId);
      if (!msg) continue;
      for (const conn of set) conn.send(msg);
    }
  }

  broadcastAll(msg: ServerMessage): void {
    this.broadcast(() => msg);
  }

  sendToSeat(seatId: string, msg: ServerMessage): void {
    const set = this.conns.get(seatId);
    if (set) for (const conn of set) conn.send(msg);
  }

  sendToHost(msg: ServerMessage): void {
    this.sendToSeat(this.actingHostSeatId, msg);
    if (this.actingHostSeatId !== this.hostSeatId) this.sendToSeat(this.hostSeatId, msg);
  }

  broadcastSeats(): void {
    this.broadcastAll({
      t: 'seats',
      seats: this.publicSeats(),
      hostSeatId: this.hostSeatId,
      actingHostSeatId: this.actingHostSeatId,
    });
  }

  publicSeats(): Seat[] {
    return this.seats.map(({ token: _token, ...rest }) => rest);
  }

  snapshotFor(seatId: string): RoomSnapshot {
    const isHost = this.isHostSeat(seatId);
    return {
      code: this.code,
      ruleset: this.ruleset,
      phase: this.phase,
      solo: this.solo,
      hostSeatId: this.hostSeatId,
      actingHostSeatId: this.actingHostSeatId,
      seats: this.publicSeats(),
      turn: this.turn,
      combat: this.combat,
      events: this.events.map((e) => this.filterEventForSeat(e, seatId)),
      seq: this.seq,
      map: this.map,
      aiConfig: isHost ? this.publicAiConfig() : null,
      aiBusy: this.aiBusy,
      script: this.script ? { name: this.script.name, size: this.script.content.length } : null,
      scriptContent: isHost && this.script ? this.script.content : null,
      toolLog: isHost ? this.toolLog.slice(-100) : [],
    };
  }

  publicAiConfig(): AiConfigPublic | null {
    if (!this.aiConfig) return null;
    const c = this.aiConfig;
    return {
      provider: c.provider,
      baseUrl: c.baseUrl,
      model: c.model,
      hasApiKey: !!c.apiKeyEnc,
      apiKeyMasked: c.apiKeyMasked,
      stream: c.stream,
      mode: c.mode,
      autoTrigger: c.autoTrigger,
      connection: c.connection,
      effectiveTransport: this.effectiveTransport(),
      disclaimerAccepted: c.disclaimerAccepted,
      temperature: c.temperature,
    };
  }

  effectiveTransport(): 'server' | 'bridge' {
    if (!this.aiConfig) return 'server';
    if (this.aiConfig.connection === 'server') return 'server';
    if (this.aiConfig.connection === 'bridge') return 'bridge';
    return isLocalEndpoint(this.aiConfig.baseUrl) ? 'bridge' : 'server';
  }

  // ============ 阶段与回合 ============

  setPhase(phase: RoomPhase, note?: string): void {
    if (this.phase === phase) return;
    this.phase = phase;
    if (phase !== 'dormant') this.prevPhase = phase;
    this.pushEvent({ type: 'phase', phase });
    if (note) this.pushEvent({ type: 'system', text: note });
    this.markDirty();
  }

  rebuildTurnOrder(): void {
    const currentSeat = this.turn.order[this.turn.index];
    this.turn.order = [...this.seats].sort((a, b) => a.joinedAt - b.joinedAt).map((s) => s.id);
    const idx = this.turn.order.indexOf(currentSeat);
    this.turn.index = idx >= 0 ? idx : 0;
  }

  currentTurnSeatId(): string | null {
    if (!this.turn.enabled || this.turn.order.length === 0) return null;
    return this.turn.order[this.turn.index] ?? null;
  }

  canSpeakIC(seatId: string): boolean {
    if (this.phase !== 'playing') return true;
    if (!this.turn.enabled) return true;
    if (this.isHostSeat(seatId)) return true;
    return this.currentTurnSeatId() === seatId;
  }

  /** 推进回合；targetSeatId 指定则点名（AI 点名/房主指定），否则座次轮转 */
  nextTurn(targetSeatId: string | null, reason: string): void {
    this.aiRunCalledNextTurn = true;
    if (this.combat?.active && this.combat.initiative.length > 0) {
      if (targetSeatId) {
        const idx = this.combat.initiative.findIndex((e) => e.seatId === targetSeatId);
        if (idx >= 0) this.combat.index = idx;
      } else {
        this.combat.index = (this.combat.index + 1) % this.combat.initiative.length;
        if (this.combat.index === 0) this.combat.round++;
      }
      const entry = this.combat.initiative[this.combat.index];
      if (entry?.seatId) {
        const tIdx = this.turn.order.indexOf(entry.seatId);
        if (tIdx >= 0) this.turn.index = tIdx;
      }
      this.broadcastAll({ t: 'combat', combat: this.combat });
      this.broadcastAll({ t: 'turn', turn: this.turn });
      this.pushEvent({
        type: 'turn',
        currentSeatId: entry?.seatId ?? null,
        round: this.combat.round,
        reason: reason || `轮到 ${entry?.name ?? '?'}（先攻 ${entry?.value ?? '?'}）`,
      });
      return;
    }
    if (this.turn.order.length === 0) return;
    if (targetSeatId) {
      const idx = this.turn.order.indexOf(targetSeatId);
      if (idx >= 0) this.turn.index = idx;
    } else {
      this.turn.index = (this.turn.index + 1) % this.turn.order.length;
      if (this.turn.index === 0) this.turn.round++;
    }
    const seat = this.seatById(this.currentTurnSeatId() ?? '');
    this.broadcastAll({ t: 'turn', turn: this.turn });
    this.pushEvent({
      type: 'turn',
      currentSeatId: seat?.id ?? null,
      round: this.turn.round,
      reason: reason || (seat ? `轮到 ${seat.sheet.name || seat.nickname} 行动` : ''),
    });
  }

  // ============ 战斗 ============

  startCombat(): void {
    const initiative = this.seats.map((s) => {
      let value: number;
      if (s.sheet.ruleset === 'dnd5e') {
        value = dndInitiative(s.sheet);
      } else {
        value = s.sheet.attributes.DEX ?? 50;
      }
      return { seatId: s.id, name: s.sheet.name || s.nickname, value };
    });
    initiative.sort((a, b) => b.value - a.value || (defaultRng() < 0.5 ? -1 : 1));
    this.combat = { active: true, initiative, index: 0, round: 1 };
    this.broadcastAll({ t: 'combat', combat: this.combat });
    const orderText = initiative.map((e) => `${e.name}(${e.value})`).join(' → ');
    this.pushEvent({ type: 'combat', combat: this.combat, text: `战斗开始！先攻顺序：${orderText}` });
    const first = initiative[0];
    if (first?.seatId) {
      const tIdx = this.turn.order.indexOf(first.seatId);
      if (tIdx >= 0) {
        this.turn.index = tIdx;
        this.broadcastAll({ t: 'turn', turn: this.turn });
      }
    }
    this.markDirty();
  }

  endCombat(): void {
    this.combat = null;
    this.broadcastAll({ t: 'combat', combat: null });
    this.pushEvent({ type: 'combat', combat: null, text: '战斗结束。' });
    this.markDirty();
  }

  addInitiative(name: string, value: number): void {
    if (!this.combat) {
      this.combat = { active: true, initiative: [], index: 0, round: 1 };
    }
    this.combat.initiative.push({ seatId: null, name, value });
    this.combat.initiative.sort((a, b) => b.value - a.value);
    this.broadcastAll({ t: 'combat', combat: this.combat });
    this.markDirty();
  }

  // ============ 数值 ============

  /** 修改资源数值（hp/san/mp/法术位等），返回错误信息或 null */
  setStat(seatId: string, stat: string, value: number, reason: string, by: string): string | null {
    const seat = this.seatById(seatId);
    if (!seat) return '座位不存在';
    const resources = seat.sheet.resources as Record<string, { cur: number; max: number } | number>;
    const key = stat.toLowerCase();
    const target = resources[key];
    if (target && typeof target === 'object' && 'cur' in target) {
      const from = target.cur;
      target.cur = Math.max(0, Math.min(target.max, Math.round(value)));
      this.pushEvent({
        type: 'stat',
        seatId,
        nickname: seat.sheet.name || seat.nickname,
        stat: key,
        from,
        to: target.cur,
        reason,
        by,
      });
      this.broadcastSeats();
      this.markDirty();
      return null;
    }
    if (typeof target === 'number') {
      const from = target;
      (resources as Record<string, number>)[key] = Math.round(value);
      this.pushEvent({
        type: 'stat',
        seatId,
        nickname: seat.sheet.name || seat.nickname,
        stat: key,
        from,
        to: Math.round(value),
        reason,
        by,
      });
      this.broadcastSeats();
      this.markDirty();
      return null;
    }
    return `未知资源 "${stat}"`;
  }

  updateSheet(seatId: string, sheet: CharacterSheet): string | null {
    const seat = this.seatById(seatId);
    if (!seat) return '座位不存在';
    if (sheet.ruleset !== this.ruleset) return '角色卡规则与房间不符';
    if (sheet.ruleset === 'coc7e') recalcCocDerived(sheet);
    seat.sheet = sheet;
    this.broadcastSeats();
    this.markDirty();
    return null;
  }

  // ============ AI 配置 ============

  setAiConfig(input: AiConfigInput): string | null {
    if (input.provider === 'custom' && !input.disclaimerAccepted) {
      return '使用自定义端点前请先勾选免责声明';
    }
    if (!input.baseUrl.trim()) return 'Base URL 不能为空';
    try {
      new URL(input.baseUrl);
    } catch {
      return 'Base URL 格式无效';
    }
    const prev = this.aiConfig;
    let apiKeyEnc = prev?.apiKeyEnc ?? null;
    let apiKeyMasked = prev?.apiKeyMasked ?? '';
    if (input.apiKey !== null) {
      if (input.apiKey.trim() === '') {
        apiKeyEnc = null;
        apiKeyMasked = '';
      } else {
        apiKeyEnc = encryptSecret(input.apiKey.trim());
        apiKeyMasked = maskKey(input.apiKey.trim());
      }
    }
    this.aiConfig = {
      provider: input.provider,
      baseUrl: input.baseUrl.trim().replace(/\/+$/, ''),
      apiKeyEnc,
      apiKeyMasked,
      model: input.model.trim() || 'deepseek-chat',
      stream: input.stream,
      mode: input.mode,
      autoTrigger: input.autoTrigger,
      connection: input.connection,
      disclaimerAccepted: input.disclaimerAccepted,
      temperature: Math.max(0, Math.min(2, input.temperature)),
    };
    this.markDirty();
    this.sendToHost({ t: 'ai_config', config: this.publicAiConfig() });
    return null;
  }

  addToolLog(tool: string, args: unknown, summary: string): void {
    const entry = { ts: Date.now(), tool, args, summary };
    this.toolLog.push(entry);
    if (this.toolLog.length > 200) this.toolLog.splice(0, this.toolLog.length - 200);
    this.sendToHost({ t: 'tool_log', entry });
    this.markDirty();
  }

  dispose(): void {
    if (this.dormantTimer) clearTimeout(this.dormantTimer);
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.aiAbort?.abort();
    this.persist();
  }
}
