/** 跨重启持久化测试：建房发言 → 重启服务端 → seatToken 重连恢复 */
import { WebSocket } from 'ws';

const phase = process.argv[2];

function connect() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket('ws://localhost:3001/ws');
    const msgs = [];
    ws.on('open', () => resolve({ ws, msgs, send: (m) => ws.send(JSON.stringify(m)) }));
    ws.on('error', reject);
    ws.on('message', (raw) => msgs.push(JSON.parse(String(raw))));
  });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

if (phase === 'setup') {
  const c = await connect();
  c.send({ t: 'create_room', identity: { id: 'persist-p', nickname: '续团者' }, ruleset: 'coc7e', solo: false });
  await wait(500);
  const state = c.msgs.find((m) => m.t === 'room_state');
  c.send({ t: 'phase_set', phase: 'playing' });
  c.send({ t: 'chat', channel: 'ic', text: '这句话必须活过服务端重启' });
  await wait(500);
  console.log(JSON.stringify({ code: state.snapshot.code, token: state.seatToken, seatId: state.seatId }));
  c.ws.close();
  await wait(300);
  process.exit(0);
} else {
  const { code, token, seatId } = JSON.parse(process.argv[3]);
  const c = await connect();
  c.send({ t: 'join_room', code, identity: { id: 'persist-p', nickname: '续团者' }, seatToken: token });
  await wait(800);
  const state = c.msgs.find((m) => m.t === 'room_state');
  if (!state) throw new Error('重连失败：没有 room_state');
  const sameSeat = state.seatId === seatId;
  const hasChat = state.snapshot.events.some((e) => e.payload.type === 'chat' && e.payload.text.includes('活过服务端重启'));
  const resumed = state.snapshot.phase === 'playing';
  console.log(`同座位: ${sameSeat}, 历史保留: ${hasChat}, 阶段恢复(dormant->playing): ${resumed}`);
  c.ws.close();
  process.exit(sameSeat && hasChat && resumed ? 0 : 1);
}
