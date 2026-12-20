# 更新日志

本项目遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## 未发布

### 新增

- 根目录新增单文件构建 `index.js`（约 49 KB、无依赖、无 `import`）：整份复制粘贴进 Cloudflare 控制台即可部署，不需要 Node 或 Wrangler。
- 新增 `npm run bundle`（`scripts/bundle.mjs`）：从 `src/` 重新生成 `index.js`，生成前校验「不含 import、有 default export」，不合格就不落盘。
- README 增加「零工具部署」，控制台部署步骤改为直接粘贴单文件；CI 增加 `index.js` 与源码同步校验。
- 新增作者 / 组织主页代理：在代理地址后拼 `https://github.com/<用户名>` 即可只读浏览公开主页（含 `?tab=repositories`、`stars`、`followers`、`following` 等标签页），页内导航、头像与样式都留在代理内；首页新增「作者主页」示例，GitHub 保留路径（`/settings`、`/notifications` 等）不会被误判为主页。

## 2.0.0 — 2026-12-04

基于 [hunshcn/gh-proxy](https://github.com/hunshcn/gh-proxy) 的完整重写。链接格式保持兼容，线上行为有可见变化。

### 修复

- **修复「输入链接点下载返回 Not Found」**：原版对无法识别的路径回落到 `hunshcn.github.io/gh-proxy/` + 路径，该静态站已 404。现在改为返回带说明的错误页，并在页面上列出支持的链接形态。
- 修复 release 资产在部分网络下 502：上游连接被重置时，对无请求体的 GET/HEAD 自动重试一次。
- 修复流式请求体（`git clone` 的 `git-upload-pack`）遇到 307/308 时被吞掉的问题：现在把重定向改写回代理域名后交还给客户端。

### 变更

- 代码改为 Cloudflare Workers ES Module（`export default { fetch }`），零运行时依赖，`src/` 可直接部署。
- 请求头改为白名单转发：不再把 `cookie`、`accept-encoding`、`cf-*` 原样带给 GitHub。
- 响应头过滤：移除 `set-cookie`、CSP、HSTS 等对代理源站无意义的头。
- 重定向全部在服务端跟随（最多 `MAX_REDIRECTS` 跳），每一跳校验域名白名单。
- 移除 jsDelivr 加速开关（20MB 体积上限、不支持 release 资产，加速后更容易 404）。
- 落地页重做：链接校验、示例、健康状态、深浅色、中英切换；错误页按状态码给出具体原因。

### 新增

- `GET /healthz` 健康检查，返回名称、版本、提交、挂载前缀。
- 严格域名白名单，阻断开放代理 / SSRF 用法；`WHITELIST` 可按仓库限制。
- `Range` / `If-Range` / `ETag` 透传，支持断点续传与多线程下载。
- 私有仓库 `git clone https://TOKEN@代理/https://github.com/...`。
- `?q=` 旧链接 301 到新格式；`/gh` 自动补斜杠。
- 45 个 `node:test` 单元测试（mock fetch，不访问网络）。
- GitHub Actions：CI（Node 22/24，测试 + 打包校验）、tag 自动部署。

[2.0.0]: https://github.com/4KAForever11/gh-proxy-next/releases/tag/v2.0.0
