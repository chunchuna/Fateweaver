import type { Ruleset } from '@fateweaver/shared';
import { loadRoomRow } from './db.ts';
import { Room } from './room.ts';

const rooms = new Map<string, Room>();

function generateCode(): string {
  for (let i = 0; i < 50; i++) {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    if (!rooms.has(code) && !loadRoomRow(code)) return code;
  }
  throw new Error('无法生成房间码');
}

export function createRoom(ruleset: Ruleset, solo: boolean): Room {
  const code = generateCode();
  const room = new Room(code, ruleset, solo);
  room.onEmpty = () => evict(code);
  rooms.set(code, room);
  return room;
}

/** 先查内存，其次从 SQLite 载入（跨天续团） */
export function getRoom(code: string): Room | null {
  const inMem = rooms.get(code);
  if (inMem) return inMem;
  const row = loadRoomRow(code);
  if (!row) return null;
  try {
    const room = Room.fromJSON(row);
    room.onEmpty = () => evict(code);
    rooms.set(code, room);
    return room;
  } catch (err) {
    console.error(`[room ${code}] 反序列化失败:`, err);
    return null;
  }
}

function evict(code: string): void {
  const room = rooms.get(code);
  if (room && room.connectedCount() === 0) {
    room.persist();
    rooms.delete(code);
  }
}

export function persistAll(): void {
  for (const room of rooms.values()) room.persist();
}
