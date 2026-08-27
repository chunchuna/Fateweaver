import type {
  ClientMessage,
  Identity,
  RoomEvent,
  RoomSnapshot,
  Ruleset,
  Seat,
  ServerMessage,
} from '@fateweaver/shared';
import { loadIdentity, saveNickname, seatTokenKey } from './identity';
import { abortBridgeFetch, handleBridgeFetch } from './bridge';

type Status = 'idle' | 'connecting' | 'connected' | 'reconnecting';

const MAX_CLIENT_EVENTS = 600;

class GameClient {
  identity = $state<Identity>(loadIdentity());
  status = $state<Status>('idle');
  room = $state<RoomSnapshot | null>(null);
  seatId = $state('');
  toast = $state<{ kind: 'error' | 'info'; text: string } | null>(null);
  joinError = $state('');
  /** 正在流式输出的 AI 叙事 */
  aiStream = $state<{ runId: string; text: string } | null>(null);
  aiTestResult = $state<{ ok: boolean; message: string } | null>(null);
  aiTesting = $state(false);

  private ws: WebSocket | null = null;
  private desired: { kind: 'create'; ruleset: Ruleset; solo: boolean } | { kind: 'join'; code: string } | null = null;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;

  // ---- 派生便捷访问 ----

  get mySeat(): Seat | null {
    return this.room?.seats.find((s) => s.id === this.seatId) ?? null;
  }

  get isHost(): boolean {
    if (!this.room) return false;
    return this.seatId === this.room.hostSeatId || this.seatId === this.room.actingHostSeatId;
  }

  get currentTurnSeat(): Seat | null {
    const room = this.room;
    if (!room || !room.turn.enabled) return null;
    const id = room.turn.order[room.turn.index];
    return room.seats.find((s) => s.id === id) ?? null;
  }

  get canSpeakIC(): boolean {
    const room = this.room;
    if (!room) return false;
    if (room.phase !== 'playing' || !room.turn.enabled) return true;
    if (this.isHost) return true;
    return this.currentTurnSeat?.id === this.seatId;
  }

  // ---- 对外操作 ----

  setNickname(nickname: string): void {
    this.identity = saveNickname(this.identity, nickname);
  }

  createRoom(ruleset: Ruleset, solo: boolean): void {
    this.joinError = '';
    this.desired = { kind: 'create', ruleset, solo };
    this.open();
  }

  joinRoom(code: string): void {
    this.joinError = '';
    this.desired = { kind: 'join', code: code.trim() };
    this.open();
  }

  leaveRoom(): void {
    this.desired = null;
    this.send({ t: 'leave_room' });
    this.room = null;
    this.seatId = '';
    this.aiStream = null;
    this.status = 'idle';
    this.ws?.close();
    this.ws = null;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    location.hash = '#/';
  }

  send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  showToast(kind: 'error' | 'info', text: string): void {
    this.toast = { kind, text };
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => (this.toast = null), 4500);
  }

  // ---- 连接管理 ----

  private wsUrl(): string {
    const configured = import.meta.env.VITE_WS_URL as string | undefined;
    if (configured) return configured.replace(/\/$/, '');
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    return `${proto}://${location.host}/ws`;
  }

  private open(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      // 已有连接：直接发送目标请求
      if (this.ws.readyState === WebSocket.OPEN) this.sendDesired();
      return;
    }
    this.status = this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting';
    const ws = new WebSocket(this.wsUrl());
    this.ws = ws;

    ws.onopen = () => {
      this.status = 'connected';
      this.reconnectAttempts = 0;
      this.sendDesired();
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => this.send({ t: 'ping' }), 25000);
    };

    ws.onmessage = (e) => {
      try {
        this.handleMessage(JSON.parse(String(e.data)) as ServerMessage);
      } catch (err) {
        console.error('消息处理失败', err);
      }
    };

    ws.onclose = () => {
      if (this.pingTimer) {
        clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.desired) {
        // 断线重连（指数退避）
        this.status = 'reconnecting';
        const delay = Math.min(800 * 2 ** this.reconnectAttempts, 8000);
        this.reconnectAttempts++;
        this.reconnectTimer = setTimeout(() => this.open(), delay);
      } else {
        this.status = 'idle';
      }
    };
  }

  private sendDesired(): void {
    const d = this.desired;
    if (!d) return;
    if (d.kind === 'create') {
      this.send({ t: 'create_room', identity: this.identity, ruleset: d.ruleset, solo: d.solo });
    } else {
      const token = localStorage.getItem(seatTokenKey(d.code)) ?? undefined;
      this.send({
        t: 'join_room',
        code: d.code,
        identity: this.identity,
        seatToken: token,
        lastSeq: this.room?.code === d.code ? this.room.seq : undefined,
      });
    }
  }

  // ---- 消息处理 ----

  private handleMessage(msg: ServerMessage): void {
    switch (msg.t) {
      case 'room_state': {
        this.room = msg.snapshot;
        this.seatId = msg.seatId;
        localStorage.setItem(seatTokenKey(msg.snapshot.code), msg.seatToken);
        this.desired = { kind: 'join', code: msg.snapshot.code };
        location.hash = `#/room/${msg.snapshot.code}`;
        return;
      }
      case 'event':
        this.applyEvent(msg.event);
        return;
      case 'seats': {
        if (!this.room) return;
        this.room.seats = msg.seats;
        this.room.hostSeatId = msg.hostSeatId;
        this.room.actingHostSeatId = msg.actingHostSeatId;
        return;
      }
      case 'turn':
        if (this.room) this.room.turn = msg.turn;
        return;
      case 'combat':
        if (this.room) this.room.combat = msg.combat;
        return;
      case 'map':
        if (this.room) this.room.map = msg.map;
        return;
      case 'ai_config':
        if (this.room) this.room.aiConfig = msg.config;
        return;
      case 'ai_busy':
        if (this.room) this.room.aiBusy = msg.busy;
        return;
      case 'ai_chunk': {
        if (this.aiStream?.runId === msg.runId) {
          this.aiStream.text += msg.delta;
        } else {
          this.aiStream = { runId: msg.runId, text: msg.delta };
        }
        return;
      }
      case 'ai_run_done':
        if (this.aiStream?.runId === msg.runId) this.aiStream = null;
        return;
      case 'ai_test_result':
        this.aiTesting = false;
        this.aiTestResult = { ok: msg.ok, message: msg.message };
        return;
      case 'script_info':
        if (this.room) {
          this.room.script = msg.script;
          this.room.scriptContent = msg.scriptContent;
        }
        return;
      case 'tool_log':
        if (this.room) {
          this.room.toolLog.push(msg.entry);
          if (this.room.toolLog.length > 200) this.room.toolLog.splice(0, this.room.toolLog.length - 200);
        }
        return;
      case 'bridge_fetch':
        void handleBridgeFetch(msg.payload, (m) => this.send(m));
        return;
      case 'bridge_abort':
        abortBridgeFetch(msg.requestId);
        return;
      case 'error': {
        if (msg.code === 'room_not_found') {
          this.joinError = msg.message;
          this.desired = null;
          this.room = null;
          this.status = 'idle';
          location.hash = '#/';
        } else {
          this.showToast('error', msg.message);
        }
        return;
      }
      case 'pong':
        return;
    }
  }

  private applyEvent(event: RoomEvent): void {
    const room = this.room;
    if (!room) return;
    if (event.seq <= room.seq) return; // 去重
    room.events.push(event);
    if (room.events.length > MAX_CLIENT_EVENTS) room.events.splice(0, room.events.length - MAX_CLIENT_EVENTS);
    room.seq = event.seq;
    const p = event.payload;
    if (p.type === 'phase') room.phase = p.phase;
    if (p.type === 'ai_message' && this.aiStream?.runId === p.runId) {
      this.aiStream = null;
    }
  }
}

export const game = new GameClient();
