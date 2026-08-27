import type {
  AiConnection,
  AiMode,
  AiProvider,
  Channel,
  CharacterSheet,
  Identity,
  MapState,
  RoomEvent,
  RoomSnapshot,
  Ruleset,
} from './types.js';

// ============ 客户端 -> 服务端 ============

export interface AiConfigInput {
  provider: AiProvider;
  baseUrl: string;
  apiKey: string | null; // null = 保持不变
  model: string;
  stream: boolean;
  mode: AiMode;
  autoTrigger: boolean;
  connection: AiConnection;
  disclaimerAccepted: boolean;
  temperature: number;
}

export type ClientMessage =
  | { t: 'create_room'; identity: Identity; ruleset: Ruleset; solo: boolean }
  | { t: 'join_room'; code: string; identity: Identity; seatToken?: string; lastSeq?: number }
  | { t: 'leave_room' }
  | { t: 'chat'; channel: Channel; text: string }
  | { t: 'roll'; formula: string; secret: boolean; reason: string }
  | {
      t: 'check';
      skill: string;
      // CoC
      bonusDice?: number;
      penaltyDice?: number;
      // DnD
      advantage?: 'none' | 'adv' | 'dis';
      dc?: number | null;
    }
  | { t: 'san_check'; lossFormula: string }
  | { t: 'sheet_update'; seatId: string; sheet: CharacterSheet }
  | { t: 'stat_set'; seatId: string; stat: string; value: number; reason: string }
  | { t: 'phase_set'; phase: 'playing' | 'lobby' }
  | { t: 'turn_toggle'; enabled: boolean }
  | { t: 'turn_next' }
  | { t: 'turn_set'; seatId: string }
  | { t: 'combat_start' }
  | { t: 'combat_end' }
  | { t: 'initiative_add'; name: string; value: number }
  | { t: 'ai_config_set'; config: AiConfigInput }
  | { t: 'ai_test' }
  | { t: 'ai_trigger'; instruction: string }
  | { t: 'ai_stop' }
  | { t: 'gm_say'; text: string } // 房主以 GM 身份发言（接管）
  | { t: 'script_set'; name: string; content: string }
  | { t: 'script_clear' }
  | { t: 'map_scene_add'; name: string; cols: number; rows: number }
  | { t: 'map_scene_switch'; sceneId: string }
  | { t: 'map_scene_remove'; sceneId: string }
  | { t: 'map_token_add'; sceneId: string; label: string; color: string; x: number; y: number }
  | { t: 'map_token_move'; sceneId: string; tokenId: string; x: number; y: number }
  | { t: 'map_token_remove'; sceneId: string; tokenId: string }
  | { t: 'bridge_chunk'; requestId: string; data: string }
  | { t: 'bridge_end'; requestId: string; status: number }
  | { t: 'bridge_error'; requestId: string; error: string }
  | { t: 'ping' };

// ============ 服务端 -> 客户端 ============

export interface BridgeFetchPayload {
  requestId: string;
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}

export type ServerMessage =
  | { t: 'room_state'; seatToken: string; seatId: string; snapshot: RoomSnapshot }
  | { t: 'event'; event: RoomEvent }
  | { t: 'seats'; seats: RoomSnapshot['seats']; hostSeatId: string; actingHostSeatId: string }
  | { t: 'turn'; turn: RoomSnapshot['turn'] }
  | { t: 'combat'; combat: RoomSnapshot['combat'] }
  | { t: 'map'; map: MapState }
  | { t: 'ai_config'; config: RoomSnapshot['aiConfig'] }
  | { t: 'ai_busy'; busy: boolean }
  | { t: 'ai_chunk'; runId: string; delta: string }
  | { t: 'ai_run_done'; runId: string }
  | { t: 'ai_test_result'; ok: boolean; message: string }
  | { t: 'script_info'; script: RoomSnapshot['script']; scriptContent: string | null }
  | { t: 'tool_log'; entry: { ts: number; tool: string; args: unknown; summary: string } }
  | { t: 'bridge_fetch'; payload: BridgeFetchPayload }
  | { t: 'bridge_abort'; requestId: string }
  | { t: 'error'; code: string; message: string }
  | { t: 'pong' };

// ============ 工具函数 ============

export function isLocalEndpoint(baseUrl: string): boolean {
  try {
    const u = new URL(baseUrl);
    const h = u.hostname.toLowerCase();
    if (h === 'localhost' || h === '::1' || h === '0.0.0.0') return true;
    if (h.endsWith('.local') || h.endsWith('.lan') || h.endsWith('.internal')) return true;
    if (/^127\./.test(h)) return true;
    if (/^10\./.test(h)) return true;
    if (/^192\.168\./.test(h)) return true;
    const m = /^172\.(\d+)\./.exec(h);
    if (m) {
      const second = Number(m[1]);
      if (second >= 16 && second <= 31) return true;
    }
    return false;
  } catch {
    return false;
  }
}

export const DEEPSEEK_BASE_URL = 'https://api.deepseek.com';
export const DEEPSEEK_DEFAULT_MODEL = 'deepseek-chat';
