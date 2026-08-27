import { nanoid } from 'nanoid';
import type { Identity } from '@fateweaver/shared';

const KEY = 'fw.identity';

const ADJECTIVES = ['勇敢的', '机敏的', '沉默的', '好奇的', '幸运的', '谨慎的', '狂热的', '冷静的'];
const NOUNS = ['调查员', '游侠', '学者', '诗人', '猎人', '旅者', '术士', '侦探'];

function randomNickname(): string {
  const a = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
  const n = NOUNS[Math.floor(Math.random() * NOUNS.length)];
  return `${a}${n}${Math.floor(Math.random() * 90 + 10)}`;
}

/** 免注册本地身份：localStorage 持久化的随机 ID + 昵称 */
export function loadIdentity(): Identity {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Identity;
      if (parsed.id && parsed.nickname) return parsed;
    }
  } catch {
    // 忽略损坏数据
  }
  const identity: Identity = { id: nanoid(16), nickname: randomNickname() };
  localStorage.setItem(KEY, JSON.stringify(identity));
  return identity;
}

export function saveNickname(identity: Identity, nickname: string): Identity {
  const next = { ...identity, nickname: nickname.trim().slice(0, 24) || identity.nickname };
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

export function seatTokenKey(roomCode: string): string {
  return `fw.seat.${roomCode}`;
}
