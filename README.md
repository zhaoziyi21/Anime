# Anime AI · 漫剧制作系统

Next.js 全栈的 AI 漫剧（漫画剧）制作平台。多用户商业产品形态：注册登录、充值、资产库与卡片、画布、脚本→分镜→逐镜生成、ffmpeg 导出成片、发布与广场。

## 技术栈
- Next.js 15（App Router）+ React 19 + TypeScript + Tailwind CSS
- Prisma 6 + SQLite（`prisma/dev.db`，后期可换 Postgres）
- React Flow v12（画布）、ffmpeg（后端合成）、JWT 会话（jose）、bcryptjs
- 异步任务：DB 轮询 + 独立 worker（无 Redis）

## 启动

```bash
# 1) 安装依赖（已配置国内镜像 + hoisted 链接）
pnpm install

# 2) 初始化数据库（已含迁移；首次或改 schema 后执行）
pnpm exec prisma migrate deploy

# 3) 启动 Web（终端 A）
pnpm dev            # http://localhost:3000

# 4) 启动生成/导出 worker（终端 B，必须；不启动则任务永远停在「排队」）
pnpm worker         # 等价于 node --env-file=.env --env-file=.env.local --import tsx scripts/worker.ts
```

> 注：worker 与 Web 是两个进程。只开 `pnpm dev` 时点「生成」只会创建任务并冻结余额，
> 任务状态一直是 `QUEUED`，前端会一直转圈——这时要确认 worker 是否在跑。

> 注：本环境 pnpm 安装脚本被安全策略拦截，若 `prisma generate` 报缺引擎，手动执行：
> `node node_modules/@prisma/engines/scripts/postinstall.js`

## 开发者工具

```bash
# 给测试用户充值（单位：分）
node --env-file=.env scripts/topup.mjs <账号> 10000

# 把某账号设为管理员（可进入 /admin 确认入账、重置密码）
node --env-file=.env scripts/make-admin.mjs <账号>
```

## 设置收款码（充值页）

管理员登录 → `/admin` → 「收款码」标签 → 分别上传支付宝 / 微信收款码（png / jpg / webp，≤ 5MB）。
上传后，用户在超市生成充值订单时会直接看到对应二维码；同一方式重复上传即替换。

也可直接把图片放到 `storage/pay/alipay.png` / `storage/pay/wechat.png`（目录不存在时自动创建，无需重启）。

## 配置 API key（`.env.local`，仅服务端）
```
AI_GATEWAY_BASE_URL=https://api.884819.xyz/v1   # AI 中转网关（OpenAI 兼容，已接入文本/图片）
AI_GATEWAY_API_KEY=sk-...                        # 网关密钥（模型：gpt-6-sol / DeepSeek-V4-Pro / gpt-image-2 等）

DEEPSEEK_API_KEY=...      # 已真实接入（文本，官方直连）
VOLCENGINE_API_KEY=...    # 火山引擎（豆包/即梦/Seedream/豆包语音）
QWEN_API_KEY=...          # 阿里云百炼
MINIMAX_API_KEY=...       # MiniMax
KLING_API_KEY=...         # 快手可灵
# ... 其余厂商见需求文档「开发者配置」章节
```
> 网关（`AI_GATEWAY_*`）以「AI中转」厂商出现在模型列表里，走 `lib/providers/gateway.ts`（OpenAI 兼容）。
> 未配置 key 的厂商暂未接入 provider，会明确报「尚未接入」。无 key 时可用「测试模型」（mock-text/image/video/audio）跑通全链路。

## 已实现（M0–M6）
- 登录/注册（账号+密码，JWT 会话，路由保护）
- 资产：上传/分类/角色卡/场景卡/物品卡/风格卡/音色/设定卡
- 画布：六类节点、连线、@ 引用、撤销/重做、自动保存、多画布
- 生成：任务系统 + worker、模型列表与单价（`lib/models.config.ts`）、按量计费（冻结→结算/返还）、DeepSeek 真实接入 + 测试模型
- 脚本→分镜：JSON 分镜表（10 列）、最终提示词合成、逐镜/一键生成
- 导出成片：ffmpeg 合成（图片序列→mp4）、字幕烧录、AI 标识（显式角标 + 隐式元数据）
- 商业化：充值下单→转账信息→管理员确认入账、管理后台、消耗统计、发布/作品管理、公开广场（浏览/收藏/下载）

## 已知简化（待打磨）
- 剪辑器为分镜驱动的简化导出，非完整多轨拖拽时间线；转场/BGM 闪避/音效混音/zip 打包/TTS 配音待补
- 真实图片/视频/音频厂商适配需逐家接 key；`models.config.ts` 单价为占位值需人工核对
- 充值走「手动对账」闭环，未接支付宝/微信官方支付网关
- 画布鼠标绑定用 React Flow 默认（未严格按需求文档的「左键平移/右键框选」）
- 未做举报/审核系统（按需求文档明确忽略）
# Anime
