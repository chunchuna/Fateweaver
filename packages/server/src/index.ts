import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { WebSocketServer } from 'ws';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { initDb, closeDb } from './db.ts';
import { initSecret } from './crypto.ts';
import { handleConnection, heartbeat } from './ws.ts';
import { persistAll } from './roomManager.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, '..', 'data');
const CLIENT_DIST = join(__dirname, '..', '..', 'client', 'dist');
const PORT = Number(process.env.PORT) || 3001;
const IS_PROD = process.env.NODE_ENV === 'production';

async function main(): Promise<void> {
  initSecret(join(DATA_DIR, 'secret.key'));
  initDb(join(DATA_DIR, 'fateweaver.db'));

  const app = Fastify({ logger: false });
  await app.register(cors, { origin: true });

  app.get('/api/health', async () => ({ ok: true, name: 'fateweaver', ts: Date.now() }));

  if (IS_PROD && existsSync(CLIENT_DIST)) {
    await app.register(fastifyStatic, { root: CLIENT_DIST });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api')) {
        return reply.code(404).send({ error: 'not found' });
      }
      return reply.sendFile('index.html');
    });
  }

  await app.ready();

  const wss = new WebSocketServer({ server: app.server, path: '/ws' });
  wss.on('connection', (socket) => handleConnection(socket));

  const heartbeatTimer = setInterval(() => {
    for (const socket of wss.clients) heartbeat(socket);
  }, 30000);

  const shutdown = (): void => {
    clearInterval(heartbeatTimer);
    persistAll();
    closeDb();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await app.listen({ port: PORT, host: '0.0.0.0' });
  console.log(`[fateweaver] 服务端已启动: http://localhost:${PORT} (WebSocket: ws://localhost:${PORT}/ws)`);
}

main().catch((err) => {
  console.error('服务端启动失败:', err);
  process.exit(1);
});
