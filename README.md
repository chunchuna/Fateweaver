# Fateweaver · 命运织机

AI 主持的网页跑团游戏（本地可运行完整版）。支持 **CoC 7e** 与 **DnD 5e** 双规则体系、多人联机与单人跑团、AI 守秘人（DeepSeek 官方 API / 任意 OpenAI 兼容端点）、剧本导入、服务端权威骰子、回合制发言、断线重连与跨天续团。

## 快速开始

要求：Node.js ≥ 20。

```bash
npm install
npm run dev
```

- 前端：http://localhost:5173 （已监听局域网，面杀时同一 WiFi 下的手机可直接访问 `http://<你的内网IP>:5173`）
- 后端：http://localhost:3001 （WebSocket: `ws://localhost:3001/ws`，前端通过 Vite 代理访问，无需单独配置）

打开浏览器 → 输入昵称 → 创建房间（或「单人模式一键开团」）→ 把 6 位房间码发给朋友 → 房主在 **GM 面板** 配置 AI → 开始游戏。

## 在线部署（测试）

GitHub Pages **只能托管静态前端**，跑团所需的 WebSocket 房间服务必须另有一个 Node 后端。

### 方案 A：Render 全栈（推荐，一条链接即可玩）

1. 打开 [Render Dashboard](https://dashboard.render.com) → **New** → **Blueprint**（或 Web Service）
2. 连接 GitHub 仓库 `chunchuna/Fateweaver`，Render 会自动读取根目录 `render.yaml`
3. 部署完成后访问 Render 提供的地址（如 `https://fateweaver-xxxx.onrender.com`），前后端一体，**无需额外配置**

> 免费套餐约 15 分钟无访问会休眠，首次打开需等待约 30–60 秒唤醒。

### 方案 B：GitHub Pages 前端 + Render 后端

1. 按方案 A 部署 Render 后端，记下地址
2. 在 GitHub 仓库 **Settings → Secrets and variables → Actions** 添加：
   - `FATEWEAVER_WS_URL` = `wss://你的服务.onrender.com/ws`
3. 在 **Settings → Pages** 中，Source 选择 **GitHub Actions**
4. 推送代码后 Actions 会自动部署；访问 **https://chunchuna.github.io/Fateweaver/**

其他命令：

```bash
npm test      # 服务端单元测试（骰子引擎 + CoC/DnD 规则引擎，46+ 用例）
npm run check # 全量 TypeScript 严格模式检查
npm run build # 构建前端产物
```

## 项目结构

```
packages/
├── shared/   # 前后端共享：协议类型、角色卡模板、工具函数
├── server/   # Node.js + Fastify + ws + better-sqlite3
│   └── src/
│       ├── dice.ts        # 骰子引擎（XdY±Z、kh/kl、爆炸骰、奖惩骰、优劣势）
│       ├── rules/         # CoC 7e / DnD 5e 规则引擎
│       ├── room.ts        # 房间状态机、回合、战斗、事件流、暗骰过滤
│       ├── ws.ts          # WebSocket 协议路由与权限
│       ├── ai/            # AI GM：提示词、流式解析、工具调用、桥接传输
│       ├── crypto.ts      # API Key AES-256-GCM 加密存储
│       └── db.ts          # SQLite 房间持久化
└── client/   # Svelte 5 + Vite + TypeScript + Tailwind CSS 4
    └── src/
        ├── lib/           # 本地身份、WS 客户端（自动重连）、浏览器桥接、pdf.js
        └── components/    # 房间、聊天、角色卡、骰子、先攻、Konva 地图、GM 面板
```

## 功能总览

### 身份与角色卡
- **免注册**：本地身份（随机 ID + 昵称）保存在 localStorage。
- **固定模板角色卡**：CoC 7e（九维属性、40+ 技能、HP/SAN/MP 自动派生）、DnD 5e（六属性、豁免/技能熟练、攻击、法术位）。
- **JSON 导入/导出**：角色卡面板一键导出 `.fateweaver.json`，可跨房间复用。
- **权限**：本人可改自己的卡，房主可改所有卡，其他人只读。

### 房间系统
- 创建房间生成 **6 位房间码**；支持邀请链接 `#/room/码` 直达。
- **单人模式一键开团**：直接进入「进行中」，关闭轮流发言，配好 AI 即可独自冒险。
- **断线重连**：seatToken 自动回到原座位，完整恢复历史记录（指数退避自动重连）。
- **跨天续团**：房间状态持久化到 SQLite（`packages/server/data/fateweaver.db`），服务端重启、全员离线数天后凭房间码继续。
- **房主掉线自动移交**：最早加入的在线玩家成为代理房主，原房主回归自动恢复。
- **生命周期**：筹备中 → 进行中 → 休眠（全员离线 5 分钟后入眠，有人回来自动唤醒）。

### AI 主持人（KP/DM）
- **BYOK**：房主填入自己的 DeepSeek API Key，服务端 AES-256-GCM 加密存储，**绝不下发客户端**（其他玩家连配置都看不到）。
- 支持 **DeepSeek 官方**（`https://api.deepseek.com`，`deepseek-chat` 等模型）与**自定义 OpenAI 兼容端点**。
- **流式输出**（可关）：全房间实时看到 GM 打字机叙事。
- **判定模式**：
  - 叙事模式（默认）：一切检定由系统硬算，AI 只能发起检定并按结果叙事；
  - 全权模式：AI 可用 `adjudicate` 改判、自由调数值，改判自动公示。
- **Function Calling 工具**：`roll_dice`、`request_check`（自动读角色卡目标值）、`san_check`（CoC）、`next_turn`（点名/轮转）、`start_combat` / `end_combat`（自动先攻）、`update_stat`、`adjudicate`（仅全权模式）。
- **回合驱动**：玩家 IC 发言后自动触发叙事（可关），AI 用 `next_turn` 点名下一位；AI 忘记点名时按座次轮转兜底。
- **拒答处理**：自动重试 2 次（附加系统提示），仍失败则提示房主在 GM 面板「以 GM 身份发言」接管。
- 房主可随时：手动触发（附加指令）、停止本次叙事、查看完整**工具调用日志**。

### 剧本
- 支持 **纯文本 / Markdown** 导入与直接粘贴。
- 支持 **PDF 导入**：浏览器内用 pdf.js 抽取文本，原文件不上传。
- **剧本只进 AI 的 System Prompt，玩家不可见**（房主可预览）。
- 无剧本 = **即兴模式**，AI 根据玩家行动现编故事。

### 聊天与回合
- **IC / OOC 双频道**：IC 为剧情发言（显示角色名），OOC 场外闲聊不受任何限制。
- **严格轮流发言**：进行中 + 开启回合制时，IC 只有当前回合玩家（和房主）能说；可随时切换为自由发言。
- 聊天框支持 `/r 1d100 原因` 快捷掷骰、`/rh 1d100` 暗骰。

### 骰子引擎（服务端权威，所有骰点由服务端产生）
- `XdY+Z` 多项加减、`khN`/`klN` 取高取低（如 `2d20kh1`、`4d6kh3`）、`!` 爆炸骰。
- 优势/劣势（2d20 取高/低）、CoC 奖励/惩罚骰（多十位骰取优/取劣）。
- **暗骰**：结果只有掷骰者与房主可见，其他人只看到「进行了一次暗骰」。
- 掷骰历史面板（含检定结果）。

### 双规则引擎
- **CoC 7e**：d100 技能/属性检定，大成功(1)/极难(1/5)/困难(1/2)/普通/失败/大失败(96-100 或 100)；奖惩骰；SAN 检定（`成功损失/失败损失` 公式，自动扣除）。
- **DnD 5e**：d20 检定 + 属性调整值 + 熟练加值，优势/劣势，豁免/技能/属性/攻击解析，自然 20/1；先攻 = d20 + DEX 调整值。
- **混合判定**：系统先算 → 房主可用 GM 发言宣布调整，全权模式下 AI 也可改判（公示理由）。

### 小道具
- HP/SAN/MP 资源条（±实时同步）、状态标记、物品栏、法术位。
- 先攻顺序面板（玩家自动掷先攻 + 手动添加 NPC/怪物）。
- 掷骰历史面板。
- **程序化地图**（Konva）：网格、彩色 Token 拖拽（自动吸附、全员同步）、多场景切换。

## AI 配置指南

### 方式一：DeepSeek 官方 API（推荐，多人在线）

1. 到 [platform.deepseek.com](https://platform.deepseek.com) 申请 API Key（自费，BYOK）。
2. 房主打开 **GM 面板 → AI 主持人配置**，选择「DeepSeek 官方 API」。
3. 填入 API Key，模型默认 `deepseek-chat`（也可用 `deepseek-reasoner` 等）。
4. 点「测试连接」确认可用，保存即可。

### 方式二：自定义 OpenAI 兼容端点（面杀 / 本地模型 / 网页版反代）

本应用**不内置任何逆向 DeepSeek 网页版的代码**。若你希望使用 DeepSeek 网页版额度或本地模型，可自行运行任意 **OpenAI 兼容**服务，将端点填入即可：

| 工具 | 典型 Base URL | 说明 |
|---|---|---|
| [deepseek-free-api](https://github.com/LLM-Red-Team/deepseek-free-api) 等反代 | `http://localhost:8000/v1` | 自担合规风险，API Key 填其配置的 token |
| [Ollama](https://ollama.com) | `http://localhost:11434/v1` | 本地开源模型；需 `OLLAMA_ORIGINS=*` 开启跨域 |
| [LM Studio](https://lmstudio.ai) | `http://localhost:1234/v1` | 需在 Server 设置中开启 CORS |
| 任意云端中转 | `https://your-proxy.example.com/v1` | 公网地址，服务端直连 |

配置步骤：GM 面板选「自定义 OpenAI 兼容端点」→ 填 Base URL / API Key（本地端点通常可留空）/ 模型名 → **勾选免责声明** → 测试连接 → 保存。

### 面杀桥接模式（房主浏览器桥接本地端点）

当 Base URL 是 `localhost` / `127.x` / `192.168.x` 等本地/局域网地址时（或手动选择「强制浏览器桥接」），AI 请求**不经过游戏服务端直连**，而是：

```
游戏服务端 ──WebSocket──▶ 房主浏览器 ──fetch──▶ 本地端点（反代/Ollama/LM Studio）
          ◀──流式回传────
```

这意味着：面杀时只要**房主的电脑**上跑着反代/本地模型，所有玩家（包括手机）都能享受 AI 主持，无需把本地端点暴露到公网。

注意事项：
- 桥接期间房主浏览器需保持在线；
- 本地端点必须允许 CORS 跨域（连接测试会给出具体诊断，如 Ollama 设置 `OLLAMA_ORIGINS=*`）；
- 公网端点自动走服务端直连，也可在「连接方式」中强制指定。

## 玩法速览

1. **筹备**：玩家进房 → 在「角色卡」页签编辑/导入角色 → 房主导入剧本（可选）、配置 AI。
2. **开团**：房主点「开始游戏」→ 进入回合制（可关）。
3. **进行**：玩家轮流 IC 发言 → AI 自动叙事、发起检定（`request_check` 直接读你的卡）、掷骰、点名下一位；骰子面板可随时手动掷骰/检定/过 SAN。
4. **战斗**：AI 或房主发起战斗 → 自动掷先攻 → 先攻面板推进回合。
5. **续团**：直接关浏览器即可，改天凭房间码（或邀请链接）回来继续，历史、角色卡、AI 配置、地图全都在。

## 合规声明

- 本项目仅按 **OpenAI 兼容协议**调用用户自行提供的端点，不包含、不分发任何逆向 DeepSeek 网页版的代码。
- 使用第三方反代工具（如 deepseek-free-api）可能违反相应服务条款，风险由使用者自行承担（应用内需勾选免责声明后才能使用自定义端点）。
- API Key 仅加密保存在你自己部署的服务端本地磁盘（`packages/server/data/`），不会下发给任何客户端。

## 技术栈

- **前端**：Svelte 5 (Runes) · Vite · TypeScript（严格模式）· Tailwind CSS 4 · Konva（地图）· pdf.js（剧本 PDF 解析）
- **后端**：Node.js · Fastify · ws · better-sqlite3 · AES-256-GCM（Key 加密）
- **测试**：Vitest（骰子/规则引擎单测）+ 协议级端到端脚本（`packages/server/scripts/e2e.mjs`，需先启动服务端）
