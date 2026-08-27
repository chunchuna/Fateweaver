/**
 * 端到端协议联调脚本（需要服务端已在 3001 端口运行）：
 *   node scripts/e2e.mjs
 * 覆盖：建房/加入/回合/聊天/掷骰/暗骰/检定/战斗/角色卡权限/断线重连/房主移交/AI 全链路（mock OpenAI 端点）
 */
import { WebSocket } from 'ws';
import http from 'node:http';

const WS_URL = 'ws://localhost:3001/ws';
let passed = 0;
let failed = 0;

function ok(name, cond, extra = '') {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ ${name} ${extra}`);
  }
}

class Client {
  constructor(name) {
    this.name = name;
    this.msgs = [];
    this.waiters = [];
  }
  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(WS_URL);
      this.ws.on('open', resolve);
      this.ws.on('error', reject);
      this.ws.on('message', (raw) => {
        const msg = JSON.parse(String(raw));
        this.msgs.push(msg);
        this.waiters = this.waiters.filter((w) => {
          const m = w.pred(msg) ? msg : null;
          if (m) w.resolve(m);
          return !m;
        });
      });
    });
  }
  send(msg) {
    this.ws.send(JSON.stringify(msg));
  }
  wait(pred, timeout = 8000, label = '') {
    const found = this.msgs.find(pred);
    if (found) return Promise.resolve(found);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${this.name} 等待超时: ${label}`)), timeout);
      this.waiters.push({
        pred,
        resolve: (m) => {
          clearTimeout(timer);
          resolve(m);
        },
      });
    });
  }
  waitEvent(type, pred = () => true, timeout = 8000) {
    return this.wait((m) => m.t === 'event' && m.event.payload.type === type && pred(m.event.payload), timeout, type);
  }
  clear() {
    this.msgs = [];
  }
  close() {
    this.ws.close();
  }
}

// ---- Mock OpenAI 兼容端点（测试 AI 全链路：工具调用 + SSE 流式） ----
let mockCalls = 0;
const mock = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url.includes('/models')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ data: [{ id: 'mock-gm-1' }] }));
    return;
  }
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const parsed = JSON.parse(body);
    const hasToolResult = parsed.messages.some((m) => m.role === 'tool');
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const sse = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
    mockCalls++;
    if (!hasToolResult) {
      // 第一步：调用 roll_dice + next_turn 工具
      sse({
        choices: [
          {
            delta: {
              tool_calls: [
                { index: 0, id: 'c1', function: { name: 'roll_dice', arguments: '{"formula":"1d6","reason":"测试"}' } },
                { index: 1, id: 'c2', function: { name: 'next_turn', arguments: '{}' } },
              ],
            },
          },
        ],
      });
      sse({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] });
    } else {
      sse({ choices: [{ delta: { content: '夜色渐深，' } }] });
      sse({ choices: [{ delta: { content: '旅店的灯火摇曳。' } }] });
      sse({ choices: [{ delta: {}, finish_reason: 'stop' }] });
    }
    res.write('data: [DONE]\n\n');
    res.end();
  });
});

async function main() {
  await new Promise((r) => mock.listen(9377, r));

  console.log('== 1. 建房 / 加入 ==');
  const a = new Client('A');
  await a.connect();
  a.send({ t: 'create_room', identity: { id: 'player-a', nickname: '房主阿尔' }, ruleset: 'coc7e', solo: false });
  const aState = await a.wait((m) => m.t === 'room_state', 8000, 'room_state');
  const code = aState.snapshot.code;
  ok('创建房间返回 6 位码', /^\d{6}$/.test(code));
  ok('创建者是房主', aState.snapshot.hostSeatId === aState.seatId);
  ok('默认 CoC 角色卡', aState.snapshot.seats[0].sheet.ruleset === 'coc7e');

  const b = new Client('B');
  await b.connect();
  b.send({ t: 'join_room', code, identity: { id: 'player-b', nickname: '玩家贝拉' } });
  const bState = await b.wait((m) => m.t === 'room_state');
  ok('B 加入成功', bState.snapshot.code === code);
  const c = new Client('C');
  await c.connect();
  c.send({ t: 'join_room', code, identity: { id: 'player-c', nickname: '玩家查理' } });
  const cState = await c.wait((m) => m.t === 'room_state');
  ok('C 加入成功，看到 3 个座位', cState.snapshot.seats.length === 3);

  console.log('== 2. 阶段与回合纪律 ==');
  a.send({ t: 'phase_set', phase: 'playing' });
  await b.waitEvent('phase', (p) => p.phase === 'playing');
  ok('开始游戏广播', true);

  // 当前回合是 A（最早加入）；B 说 IC 应被拒
  b.clear();
  b.send({ t: 'chat', channel: 'ic', text: '我先说！' });
  const err = await b.wait((m) => m.t === 'error');
  ok('非当前回合 IC 发言被拒', err.code === 'not_your_turn');
  b.send({ t: 'chat', channel: 'ooc', text: '场外随便说' });
  await c.waitEvent('chat', (p) => p.channel === 'ooc' && p.text === '场外随便说');
  ok('OOC 不受回合限制', true);

  a.send({ t: 'chat', channel: 'ic', text: '我环顾四周。' });
  await c.waitEvent('chat', (p) => p.channel === 'ic');
  await c.waitEvent('turn');
  ok('无 AI 时 IC 发言后自动轮转', true);
  b.send({ t: 'chat', channel: 'ic', text: '现在轮到我了。' });
  await c.waitEvent('chat', (p) => p.text === '现在轮到我了。');
  ok('轮转后 B 可以发言', true);

  console.log('== 3. 掷骰 / 暗骰 / 检定 ==');
  b.send({ t: 'roll', formula: '2d20kh1+3', secret: false, reason: '攻击' });
  const rollEv = await c.waitEvent('roll', (p) => p.reason === '攻击');
  ok('掷骰广播且明细完整', rollEv.event.payload.result.parts[0].rolls.length === 2);
  b.send({ t: 'roll', formula: 'xyz', secret: false, reason: '' });
  const badRoll = await b.wait((m) => m.t === 'error' && m.code === 'bad_formula');
  ok('非法公式被拒', !!badRoll);

  c.clear();
  a.clear();
  b.send({ t: 'roll', formula: '1d100', secret: true, reason: '偷偷摸摸' });
  const hostView = await a.waitEvent('roll', (p) => p.reason === '偷偷摸摸');
  const otherView = await c.waitEvent('roll', (p) => p.reason === '偷偷摸摸');
  ok('暗骰：房主可见结果', hostView.event.payload.hidden !== true && hostView.event.payload.result.total > 0);
  ok('暗骰：他人不可见结果', otherView.event.payload.hidden === true);

  a.send({ t: 'check', skill: '侦查', bonusDice: 1, penaltyDice: 0 });
  const checkEv = await b.waitEvent('check');
  ok(
    'CoC 检定（奖励骰）',
    checkEv.event.payload.result.kind === 'coc' && checkEv.event.payload.result.tensCandidates.length === 2,
  );
  a.send({ t: 'san_check', lossFormula: '1/1d6' });
  const sanEv = await b.waitEvent('check', (p) => p.result.kind === 'san');
  ok('SAN 检定', sanEv.event.payload.result.roll >= 1);

  console.log('== 4. 角色卡权限 ==');
  const bSheet = JSON.parse(JSON.stringify(bState.snapshot.seats.find((s) => s.id === bState.seatId).sheet));
  bSheet.name = '贝拉·怀特';
  b.send({ t: 'sheet_update', seatId: bState.seatId, sheet: bSheet });
  await a.wait((m) => m.t === 'seats' && m.seats.some((s) => s.sheet.name === '贝拉·怀特'));
  ok('本人可改自己的卡', true);
  b.send({ t: 'sheet_update', seatId: aState.seatId, sheet: bSheet });
  const forbid = await b.wait((m) => m.t === 'error' && m.code === 'forbidden');
  ok('非房主不能改他人卡', !!forbid);
  const aSheet = JSON.parse(JSON.stringify(aState.snapshot.seats[0].sheet));
  aSheet.name = '阿尔·卡彭';
  a.send({ t: 'sheet_update', seatId: bState.seatId, sheet: { ...bSheet, occupation: '医生' } });
  await c.wait((m) => m.t === 'seats' && m.seats.some((s) => s.sheet.occupation === '医生'));
  ok('房主可改所有卡', true);

  console.log('== 5. 战斗 / 先攻 ==');
  a.send({ t: 'combat_start' });
  const combatEv = await b.waitEvent('combat');
  ok('开始战斗生成先攻', combatEv.event.payload.combat.initiative.length === 3);
  a.send({ t: 'initiative_add', name: '食尸鬼', value: 65 });
  await b.wait((m) => m.t === 'combat' && m.combat?.initiative.some((e) => e.name === '食尸鬼'));
  ok('添加 NPC 先攻', true);
  a.send({ t: 'combat_end' });
  await b.wait((m) => m.t === 'combat' && m.combat === null);
  ok('结束战斗', true);

  console.log('== 6. 数值与地图 ==');
  b.send({ t: 'stat_set', seatId: bState.seatId, stat: 'hp', value: 5, reason: '摔伤' });
  const statEv = await a.waitEvent('stat', (p) => p.stat === 'hp' && p.to === 5);
  ok('资源条修改广播', !!statEv);
  const sceneId = aState.snapshot.map.activeSceneId;
  a.send({ t: 'map_token_add', sceneId, label: '贝拉', color: '#3b82f6', x: 2, y: 3 });
  const mapMsg = await b.wait((m) => m.t === 'map' && m.map.scenes[0].tokens.length === 1);
  const tokenId = mapMsg.map.scenes[0].tokens[0].id;
  b.send({ t: 'map_token_move', sceneId, tokenId, x: 5, y: 6 });
  await a.wait((m) => m.t === 'map' && m.map.scenes[0].tokens[0].x === 5);
  ok('地图 Token 添加与拖动同步', true);

  console.log('== 7. 剧本（仅房主可见） ==');
  a.send({ t: 'script_set', name: '测试剧本', content: '秘密线索：地下室藏着日记。' });
  const scriptA = await a.wait((m) => m.t === 'script_info');
  const scriptB = await b.wait((m) => m.t === 'script_info');
  ok('房主可见剧本内容', scriptA.scriptContent !== null);
  ok('玩家不可见剧本内容', scriptB.scriptContent === null && scriptB.script.name === '测试剧本');

  console.log('== 8. AI 全链路（mock 端点 + 工具调用 + 流式） ==');
  a.send({
    t: 'ai_config_set',
    config: {
      provider: 'custom',
      baseUrl: 'http://127.0.0.1:9377/v1',
      apiKey: 'test-key',
      model: 'mock-gm-1',
      stream: true,
      mode: 'narrative',
      autoTrigger: false,
      connection: 'server', // 强制服务端直连（桥接需要真实浏览器）
      disclaimerAccepted: true,
      temperature: 1.0,
    },
  });
  const cfgMsg = await a.wait((m) => m.t === 'ai_config');
  ok('AI 配置保存且 Key 不回传', cfgMsg.config.hasApiKey && cfgMsg.config.apiKeyMasked !== 'test-key');
  const bCfgLeak = b.msgs.find((m) => m.t === 'ai_config');
  ok('非房主收不到 AI 配置', !bCfgLeak);

  a.send({ t: 'ai_test' });
  const testRes = await a.wait((m) => m.t === 'ai_test_result', 10000, 'ai_test_result');
  ok('连接测试成功并列出模型', testRes.ok && testRes.message.includes('mock-gm-1'), testRes.message);

  b.clear();
  a.send({ t: 'ai_trigger', instruction: '开场' });
  await b.wait((m) => m.t === 'ai_busy' && m.busy === true);
  const toolRoll = await b.waitEvent('roll', (p) => p.nickname === 'GM', 10000);
  ok('AI 工具 roll_dice 落地为掷骰事件', toolRoll.event.payload.result.formula === '1d6');
  await b.waitEvent('turn', () => true, 10000);
  ok('AI 工具 next_turn 推进回合', true);
  const chunk = await b.wait((m) => m.t === 'ai_chunk', 10000, 'ai_chunk');
  ok('AI 流式 chunk 下发', chunk.delta.length > 0);
  const aiMsg = await b.waitEvent('ai_message', () => true, 10000);
  ok('AI 最终叙事事件', aiMsg.event.payload.text === '夜色渐深，旅店的灯火摇曳。');
  await b.wait((m) => m.t === 'ai_busy' && m.busy === false);
  const toolLogA = a.msgs.filter((m) => m.t === 'tool_log');
  ok('房主收到工具日志', toolLogA.length >= 2);
  ok('mock 端点被调用 2 次（工具循环）', mockCalls === 2, `实际 ${mockCalls}`);

  console.log('== 9. 断线重连（seatToken） ==');
  const bToken = bState.seatToken;
  b.close();
  await a.waitEvent('system', (p) => p.text.includes('断开连接'));
  const b2 = new Client('B2');
  await b2.connect();
  b2.send({ t: 'join_room', code, identity: { id: 'player-b', nickname: '玩家贝拉' }, seatToken: bToken, lastSeq: 0 });
  const b2State = await b2.wait((m) => m.t === 'room_state');
  ok('seatToken 重连回到同一座位', b2State.seatId === bState.seatId);
  ok('重连后拿到完整历史', b2State.snapshot.events.length > 10);
  ok('座位数不变', b2State.snapshot.seats.length === 3);

  console.log('== 10. 房主掉线移交 ==');
  a.close();
  const hostHandover = await b2.wait(
    (m) => m.t === 'seats' && m.actingHostSeatId !== m.hostSeatId,
    8000,
    'host handover',
  );
  ok('房主掉线后移交代理房主', hostHandover.actingHostSeatId === bState.seatId);
  // 代理房主执行房主操作
  b2.send({ t: 'turn_next' });
  await c.waitEvent('turn');
  ok('代理房主可推进回合', true);
  // 原房主回归
  const a2 = new Client('A2');
  await a2.connect();
  a2.send({ t: 'join_room', code, identity: { id: 'player-a', nickname: '房主阿尔' }, seatToken: aState.seatToken });
  const a2State = await a2.wait((m) => m.t === 'room_state');
  ok('原房主重连恢复权限', a2State.snapshot.actingHostSeatId === a2State.seatId);
  ok('重连后房主仍可见剧本', a2State.snapshot.scriptContent !== null);
  ok('重连后房主可见 AI 配置', a2State.snapshot.aiConfig?.hasApiKey === true);

  console.log('== 11. 单人模式 ==');
  const solo = new Client('S');
  await solo.connect();
  solo.send({ t: 'create_room', identity: { id: 'player-solo', nickname: '独行侠' }, ruleset: 'dnd5e', solo: true });
  const soloState = await solo.wait((m) => m.t === 'room_state');
  ok('单人模式直接进行中', soloState.snapshot.phase === 'playing');
  ok('单人模式关闭轮流发言', soloState.snapshot.turn.enabled === false);
  solo.send({ t: 'check', skill: '察觉', advantage: 'adv', dc: 12 });
  const dndCheckEv = await solo.waitEvent('check');
  ok('DnD 优势检定', dndCheckEv.event.payload.result.kind === 'dnd' && dndCheckEv.event.payload.result.rolls.length === 2);

  a2.close();
  b2.close();
  c.close();
  solo.close();
  mock.close();

  console.log(`\n结果: ${passed} 通过, ${failed} 失败`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('\nE2E 失败:', err.message);
  process.exit(1);
});
