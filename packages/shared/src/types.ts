// ============ 基础类型 ============

export type Ruleset = 'coc7e' | 'dnd5e';
export type Channel = 'ic' | 'ooc';
export type RoomPhase = 'lobby' | 'playing' | 'dormant';
export type AiMode = 'narrative' | 'full';

export interface Identity {
  id: string;
  nickname: string;
}

// ============ 骰子 ============

export interface DicePart {
  kind: 'dice';
  notation: string;
  sign: 1 | -1;
  rolls: number[];
  kept: number[];
  dropped: number[];
  exploded: number[];
  subtotal: number;
}

export interface ConstPart {
  kind: 'const';
  sign: 1 | -1;
  value: number;
}

export interface DiceResult {
  formula: string;
  parts: Array<DicePart | ConstPart>;
  total: number;
}

// ============ 检定 ============

export type CocOutcome = 'critical' | 'extreme' | 'hard' | 'regular' | 'fail' | 'fumble';
export type DndOutcome = 'crit' | 'success' | 'fail' | 'fumble';

export interface CocCheckResult {
  kind: 'coc';
  skill: string;
  target: number;
  roll: number;
  tensCandidates: number[];
  units: number;
  bonusDice: number;
  penaltyDice: number;
  outcome: CocOutcome;
  outcomeText: string;
}

export interface DndCheckResult {
  kind: 'dnd';
  label: string;
  modifier: number;
  dc: number | null;
  rolls: number[];
  pickedRoll: number;
  total: number;
  advantage: 'none' | 'adv' | 'dis';
  outcome: DndOutcome;
  outcomeText: string;
}

export interface SanCheckResult {
  kind: 'san';
  target: number;
  roll: number;
  success: boolean;
  lossFormula: string;
  loss: number;
  lossDetail: DiceResult | null;
  sanBefore: number;
  sanAfter: number;
}

export type CheckResult = CocCheckResult | DndCheckResult | SanCheckResult;

// ============ 角色卡 ============

export interface ResourceBar {
  cur: number;
  max: number;
}

export interface InventoryItem {
  name: string;
  qty: number;
  note?: string;
}

export interface CocSheet {
  ruleset: 'coc7e';
  name: string;
  occupation: string;
  age: number;
  attributes: Record<string, number>; // STR CON SIZ DEX APP INT POW EDU LUK
  resources: { hp: ResourceBar; san: ResourceBar; mp: ResourceBar };
  skills: Record<string, number>;
  background: string;
  inventory: InventoryItem[];
  status: string[];
}

export interface DndAttack {
  name: string;
  bonus: number;
  damage: string;
}

export interface DndSheet {
  ruleset: 'dnd5e';
  name: string;
  clazz: string;
  race: string;
  level: number;
  abilities: Record<string, number>; // STR DEX CON INT WIS CHA
  proficiencyBonus: number;
  resources: { hp: ResourceBar; ac: number; speed: number };
  saveProficiencies: string[]; // ability keys
  skillProficiencies: string[]; // skill names
  attacks: DndAttack[];
  spellSlots: Record<string, ResourceBar>;
  background: string;
  inventory: InventoryItem[];
  status: string[];
}

export type CharacterSheet = CocSheet | DndSheet;

// ============ 座位 ============

export interface Seat {
  id: string;
  playerId: string;
  nickname: string;
  connected: boolean;
  isHost: boolean;
  joinedAt: number;
  sheet: CharacterSheet;
}

// ============ 回合与战斗 ============

export interface TurnState {
  enabled: boolean;
  order: string[]; // seat ids
  index: number;
  round: number;
}

export interface InitiativeEntry {
  seatId: string | null; // null => NPC
  name: string;
  value: number;
}

export interface CombatState {
  active: boolean;
  initiative: InitiativeEntry[];
  index: number;
  round: number;
}

// ============ 地图 ============

export interface MapToken {
  id: string;
  label: string;
  color: string;
  x: number; // 格坐标
  y: number;
  size: number; // 占格数
}

export interface MapScene {
  id: string;
  name: string;
  cols: number;
  rows: number;
  tokens: MapToken[];
}

export interface MapState {
  scenes: MapScene[];
  activeSceneId: string;
}

// ============ AI 配置 ============

export type AiProvider = 'deepseek' | 'custom';
export type AiConnection = 'auto' | 'server' | 'bridge';

export interface AiConfigPublic {
  provider: AiProvider;
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  apiKeyMasked: string;
  stream: boolean;
  mode: AiMode;
  autoTrigger: boolean;
  connection: AiConnection;
  effectiveTransport: 'server' | 'bridge';
  disclaimerAccepted: boolean;
  temperature: number;
}

// ============ 事件 ============

export type RoomEventPayload =
  | { type: 'chat'; seatId: string; nickname: string; channel: Channel; text: string }
  | { type: 'system'; text: string }
  | {
      type: 'roll';
      seatId: string | null;
      nickname: string;
      result: DiceResult;
      reason: string;
      secret: boolean;
      hidden?: boolean; // 暗骰对非知情者的过滤标记
    }
  | { type: 'check'; seatId: string | null; nickname: string; result: CheckResult; reason: string }
  | { type: 'turn'; currentSeatId: string | null; round: number; reason: string }
  | { type: 'phase'; phase: RoomPhase }
  | { type: 'stat'; seatId: string; nickname: string; stat: string; from: number; to: number; reason: string; by: string }
  | { type: 'combat'; combat: CombatState | null; text: string }
  | { type: 'ai_message'; runId: string; text: string }
  | { type: 'ai_tool'; runId: string; tool: string; args: unknown; summary: string }
  | { type: 'adjudicate'; seatId: string | null; nickname: string; text: string; by: string };

export interface RoomEvent {
  seq: number;
  ts: number;
  payload: RoomEventPayload;
}

// ============ 房间快照（发给客户端的个性化视图） ============

export interface RoomSnapshot {
  code: string;
  ruleset: Ruleset;
  phase: RoomPhase;
  solo: boolean;
  hostSeatId: string;
  actingHostSeatId: string;
  seats: Seat[];
  turn: TurnState;
  combat: CombatState | null;
  events: RoomEvent[];
  seq: number;
  map: MapState;
  aiConfig: AiConfigPublic | null; // 仅房主可见
  aiBusy: boolean;
  script: { name: string; size: number } | null;
  scriptContent: string | null; // 仅房主可见
  toolLog: Array<{ ts: number; tool: string; args: unknown; summary: string }>; // 仅房主可见
}
