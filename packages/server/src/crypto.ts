import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

let secretKey: Buffer | null = null;

/** 首次启动生成本地密钥文件，用于加密房间内存储的 API Key（不入库明文、不下发客户端） */
export function initSecret(keyPath: string): void {
  mkdirSync(dirname(keyPath), { recursive: true });
  if (existsSync(keyPath)) {
    secretKey = Buffer.from(readFileSync(keyPath, 'utf8').trim(), 'hex');
  } else {
    secretKey = randomBytes(32);
    writeFileSync(keyPath, secretKey.toString('hex'), { mode: 0o600 });
  }
}

export function encryptSecret(plain: string): string {
  if (!secretKey) throw new Error('secret key 未初始化');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', secretKey, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString('base64');
}

export function decryptSecret(encoded: string): string {
  if (!secretKey) throw new Error('secret key 未初始化');
  const buf = Buffer.from(encoded, 'base64');
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const data = buf.subarray(28);
  const decipher = createDecipheriv('aes-256-gcm', secretKey, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

export function maskKey(key: string): string {
  if (!key) return '';
  if (key.length <= 8) return '****';
  return `${key.slice(0, 4)}****${key.slice(-4)}`;
}
