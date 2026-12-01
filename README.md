<h1 align="center">
  <img src="./public/icons/auto.svg" alt="CloudflareSub Logo" height="40" align="absmiddle" /> CloudflareSub
</h1>

<p align="center"><em>一个轻量化的优选IP订阅器</em></p>

<p align="center">
  <img src="https://img.shields.io/badge/license-MIT-2ea44f" alt="License MIT" />
  <img src="https://img.shields.io/badge/platform-Windows-0078D6" alt="Windows" />
  <img src="https://img.shields.io/badge/platform-macOS-111111" alt="macOS" />
  <img src="https://img.shields.io/badge/platform-Linux-FCC624?logo=linux&logoColor=black" alt="Linux" />
  <img src="https://img.shields.io/badge/runtime-Cloudflare%20Workers-F38020?logo=cloudflare&logoColor=white" alt="Cloudflare Workers" />
  <img src="https://img.shields.io/badge/status-active-00C853" alt="Status Active" />
</p>

## 功能特性

- 支持 `vmess`、`vless`、`trojan` 节点解析
- 支持 Base64 订阅文本自动展开
- 支持 `host[:port][#remark]` 格式的优选地址
- 结果写入 Workers KV，生成 `/sub/:id` 短链
- 相同输入自动去重（7 天 TTL）
- 支持 `SUB_ACCESS_TOKEN` 访问令牌保护
- 支持导出：Raw（Base64）/ Clash（YAML）/ Surge（文本）

## 项目结构

```text
cloudflaresub/
├─ src/
│  ├─ worker.js      # Worker 入口（API + 订阅输出）
│  ├─ core.js        # 解析/渲染核心函数（测试使用）
│  ├─ combined.js    # 聚合订阅抓取/解析/合并/渲染
│  └─ combinedPage.js # 场景规则页面
├─ public/           # 前端静态资源
├─ tests/smoke.mjs   # Smoke test
├─ wrangler.toml
└─ package.json
```

## 快速开始（Cloudflare 网页端）
```text
视频部署流程：https://youtu.be/E5PI0LsQ43M
```
下面按 Cloudflare Dashboard 流程操作，尽量不依赖命令行。

### 1) 准备代码

- 把本项目代码放到本地（你现在已经有）
- 确认 `wrangler.toml` 中 `name`、`main`、`assets` 路径与项目一致

### 2) 在 Dashboard 创建 Worker

- 打开 Cloudflare Dashboard
- 进入 `Workers & Pages`
- 点击 `Create application` -> `Create Worker`
- 先创建一个 Worker（用于初始化项目）

### 3) 绑定到 GitHub 仓库（推荐）

- 在 `Workers & Pages` 点击 `Create` -> `Import a repository`
- 授权 GitHub，并选择仓库 `InfiCheesy/cloudflaresub`
- 构建设置建议：
  - Framework preset: `None`
  - Build command: 留空
  - Build output directory: 留空
- 保存并开始部署

说明：这个项目是 Worker 项目，入口在 `src/worker.js`，静态资源在 `public/`。

### 4) 创建 KV Namespace

- 进入 `Storage & Databases` -> `KV`
- 点击 `Create namespace`
- 名称建议：`SUB_STORE`

### 5) 给 Worker 绑定 KV

- 回到 Worker 项目页面
- 进入 `Settings` -> `Bindings`
- 点击 `Add binding`，类型选择 `KV namespace`
- Variable name 填：`SUB_STORE`
- Namespace 选择上一步创建的 KV
- 保存并重新部署

### 6) 配置访问令牌 Secret

- 在 Worker 项目中进入 `Settings` -> `Variables`
- 在 `Secrets` 区域添加：
  - Key: `SUB_ACCESS_TOKEN`
  - Value: 你自定义的一串令牌
- 保存后重新部署

说明：
- 设置后，请求 `/sub/:id` 必须带 `?token=...`
- 不设置也可运行，但订阅链接没有二次访问保护

### 7) 验证线上服务

- 打开 Worker 域名（如 `https://<name>.<subdomain>.workers.dev`）
- 访问首页 `/`，应看到前端表单
- 在页面输入节点和优选地址，点击生成
- 拿到 `/sub/:id` 后测试：
  - `?target=raw&token=...`
  - `?target=clash&token=...`
  - `?target=surge&token=...`

### 8) 后续更新代码

- 如果你使用 GitHub 自动部署：直接 push 到对应分支，Cloudflare 会自动重新部署
- 如果你不用 GitHub 自动部署：可在 Dashboard 在线编辑器中修改后手动部署

## API 说明

### `POST /api/generate`

输入原始节点与优选地址，返回短链订阅。

请求体示例：

```json
{
  "nodeLinks": "vmess://...\nvless://...",
  "preferredIps": "104.16.1.2#HK\n104.17.2.3:2053#US",
  "namePrefix": "CF",
  "keepOriginalHost": true
}
```

字段说明：
- `nodeLinks`: 多行节点链接
- `preferredIps`: 多行优选地址，格式 `host[:port][#remark]`
- `namePrefix`: 节点名附加前缀
- `keepOriginalHost`: 是否保留原始 Host/SNI（默认 `true`）

返回示例（节选）：

```json
{
  "ok": true,
  "shortId": "AbC123xYz9",
  "urls": {
    "auto": "https://<worker>/sub/AbC123xYz9?token=...",
    "raw": "https://<worker>/sub/AbC123xYz9?target=raw&token=...",
    "clash": "https://<worker>/sub/AbC123xYz9?target=clash&token=...",
    "surge": "https://<worker>/sub/AbC123xYz9?target=surge&token=..."
  }
}
```

### `GET /sub/:id`

按 `target` 返回订阅内容：
- `target=raw`（默认）
- `target=clash`
- `target=surge`

示例：

```bash
curl "https://<worker>/sub/<id>?target=clash&token=<SUB_ACCESS_TOKEN>"
```

## 聚合订阅（可选）

同一个 Worker 还可以把「Cloudflare 优选 IP 的 VMess 订阅」与「3X-UI 的 Mihomo 订阅」合并成一份可直接导入 Clash Verge Rev / Mihomo 的配置：

```text
GET /combined/:token
GET /combined/:token/ui
```

- `/combined/:token` 返回 `text/yaml; charset=utf-8`。
- `/combined/:token/ui` 是场景化规则页面，可选「看视频 / 下载 / 全部 / 最小」预设，也可自由勾选规则。
- 节点固定来自两处：VMess 源全部保留，3X-UI 源只保留 VLESS + Hysteria2，并过滤掉 3X-UI 里的 VMess。
- 目标节点数：50 个 `VMess-US-01..50` + `VLESS-LA-REALITY` + `HY2-LA-UDP`。实际数量与 `EXPECTED_VMESS_COUNT` 不一致时会在 `Warning` 响应头里说明，不会静默丢节点。
- 输出包含 `🚀 节点选择`、`♻️ 自动选择`（url-test）、`VMess 优选 IP`、`VLESS Reality`、`Hysteria2 UDP` 策略组。

### 环境变量 / Secrets

在 Worker 的 `Settings -> Variables and Secrets` 中添加：

| 名称 | 类型 | 说明 |
| --- | --- | --- |
| `COMBINED_VMESS_SUB_URL` | Secret | 优选 IP VMess 订阅地址（必须是 HTTPS） |
| `COMBINED_XUI_SUB_URL` | Secret | 3X-UI Mihomo 订阅地址（必须是 HTTPS） |
| `COMBINED_SUB_TOKEN` | Secret | `/combined/:token` 的访问令牌，建议随机生成 |
| `EXPECTED_VMESS_COUNT` | Text | 预期 VMess 数量，默认 `50` |
| `COMBINED_FETCH_TIMEOUT_MS` | Text | 单源请求超时，默认 `10000` |
| `COMBINED_MAX_RESPONSE_BYTES` | Text | 单源响应体上限，默认 `2097152`（2 MiB） |
| `COMBINED_CACHE_TTL_SECONDS` | Text | 内存缓存秒数，默认 `300`，设为 `0` 关闭 |

命令行方式：

```bash
npx wrangler secret put COMBINED_VMESS_SUB_URL
npx wrangler secret put COMBINED_XUI_SUB_URL
npx wrangler secret put COMBINED_SUB_TOKEN
# 可选，作为普通变量写在 wrangler.toml 或 Dashboard
npx wrangler secret put EXPECTED_VMESS_COUNT
npm run deploy
```

本地开发时把同样的键写进 `.dev.vars`（已在 `.gitignore` 中）。

### 场景规则

`/combined/:token/ui` 生成的链接形如：

```text
/combined/<token>?selectedRules=["Streaming","Youtube","Bilibili","AI Services","Non-China","Location:CN","Private"]&name=看视频
```

`selectedRules` 只接受页面内置的规则分类；未知项会被忽略。`name` 只用于 `Content-Disposition` 文件名，不参与缓存。

规则预设默认只代理明确选中的服务，未命中的流量走 `DIRECT`；需要全局代理时勾选 `All Traffic`，需要“非中国流量走代理”时勾选 `Non-China`。`All Traffic` 会把最后的 `MATCH` 指向 `🚀 节点选择`。

### 错误与安全

- 缺少配置：`500`；token 错误：`403`；订阅源 HTTP/网络/解析失败：`502`。
- 只允许 `https://`，拒绝 `localhost`、`.local`、私网/回环 IP 字面量。
- 单源请求有超时和响应体大小上限；失败不会输出“看似成功但缺节点”的订阅。
- 不记录订阅 URL、UUID、密码或 token。
- 内存缓存按 Worker isolate 隔离，可能在不同 isolate 重复拉取，但输出结果一致。

### 验证

```bash
npm run check
curl -sS -D - -o /dev/null "https://<worker>/combined/<token>"
```

正常时应返回 `200`、`content-type: text/yaml`、`x-combined-total-count: 52`。

## 前端页面

根路径 `/` 提供网页表单（来自 `public/`）：
- 粘贴节点链接
- 粘贴优选 IP / 域名
- 生成并展示各客户端订阅链接
- 一键复制 / 生成二维码


## 注意事项

- `src/worker.js` 当前是 KV 短链方案，不依赖 `SUB_LINK_SECRET`
- 每条订阅记录默认保存 7 天（TTL）
- Surge 导出当前仅包含 `vmess` / `trojan`

## License

MIT
