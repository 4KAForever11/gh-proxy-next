# gh-proxy-next

**简体中文** | [English](./README.en.md)

> GitHub 文件 / Release / 仓库与作者主页加速代理，跑在 Cloudflare Workers 上。
> 这是 [hunshcn/gh-proxy](https://github.com/hunshcn/gh-proxy) 的现代化重写版：ES Module、零依赖、只放行 GitHub 自家的域名、带测试与 CI。

[![CI](https://github.com/4KAForever11/gh-proxy-next/actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml)
[![Deploy](https://github.com/4KAForever11/gh-proxy-next/actions/workflows/deploy.yml/badge.svg)](../../actions/workflows/deploy.yml)

**在线示例**：<https://gh-proxy.gdpicp.top> —— 把 GitHub 链接拼在它后面就能试：

```
https://gh-proxy.gdpicp.top/https://github.com/cli/cli/releases/download/v2.40.0/gh_2.40.0_windows_amd64.zip
```

公开实例，仅供试用与验证效果：不保证长期可用、不保证带宽，也随时可能限流。日常使用请照下面的方式部署一个自己的。

> **仓库或作者主页打不开？** 近期公共站点使用人数较多，GitHub 可能限制共享出口的网页访问，显示 `Access has been restricted`。已有的 Release 附件、源码压缩包和 raw 下载链接通常仍可直接使用，无需令牌。也可以[使用个人令牌查看公开主页概览](#使用个人令牌查看公开主页概览)。

把 GitHub 的下载链接前面拼上你的 Worker 域名即可：

```
https://你的域名/https://github.com/cli/cli/releases/download/v2.40.0/gh_2.40.0_windows_amd64.zip
```

不想装任何东西？把根目录的 [index.js](./index.js) 全选复制、粘进 Cloudflare 控制台就能用，步骤见下方 [快速部署](#快速部署)。

---

## 为什么会有这个项目

原版 `hunshcn/gh-proxy` 已经很久没有更新，几个实际问题在 2024 年之后陆续暴露：

| 现象 | 原因 |
| --- | --- |
| 输入仓库主页 / releases 页面后点下载，返回 `未找到` | 原版对无法识别的路径会回落到 `https://hunshcn.github.io/gh-proxy/` + 路径，而这个静态站点现在返回 404，用户看到的就是一句 `未找到` |
| 部分链接 403 | 原版把浏览器的请求头整包转发给 GitHub，包含 `cookie`、`accept-encoding` 等 |
| `jsDelivr` 加速开关形同虚设 | jsDelivr 有 20MB 体积上限，且不支持 release 资产，加速后反而更容易 404 |
| 无法区分「网页」和「文件」 | 缺少明确的错误提示，用户不知道是自己贴错了链接 |

`gh-proxy-next` 针对这些点重写：明确的错误页、严格的域名白名单、重定向在服务端完成、流式转发不占内存、`git clone` 可用、带单元测试和 GitHub Actions。

## 支持的链接

| 你贴的链接 | 实际代理到 |
| --- | --- |
| `github.com/o/r/releases/download/tag/file` | `github.com` → 跟随 302 到 `release-assets.githubusercontent.com` |
| `github.com/o/r/releases/latest/download/file` | 同上，自动取最新 release |
| `github.com/o/r/archive/refs/heads/main.zip` | `codeload.github.com` |
| `github.com/o/r/archive/main.tar.gz` | 同上 |
| `github.com/o/r/blob/main/path/file` | `raw.githubusercontent.com/o/r/main/path/file` |
| `github.com/o/r/raw/main/path/file` | 同上 |
| `raw.githubusercontent.com/o/r/main/path/file` | 原样转发（支持 `Range` 断点续传） |
| `gist.github.com/user/id/raw/file` | `gist.githubusercontent.com` |
| `gist.githubusercontent.com/...` | 原样转发 |
| `github.com/o/r.git` （`git clone` / `git fetch`） | `info/refs` + `git-upload-pack`，支持私有仓库 token |
| `github.com/USER` | 只读作者 / 组织主页，支持 `?tab=repositories` 等标签页 |
| `username.github.io/project/` | GitHub Pages 静态网站及站内资源 |

### 浏览 GitHub Pages

在静态网站的完整地址前加上代理域名和斜杠，或点击首页的 **GitHub Pages** 示例。以 [RustDNS 文档](https://4kaforever11.github.io/rust-dns-tool/) 为例，保留项目路径末尾的斜杠即可。

```text
https://gh-proxy.gdpicp.top/https://4kaforever11.github.io/rust-dns-tool/
```

支持 `用户名.github.io/` 和 `用户名.github.io/项目名/`，站内样式、脚本和图片可通过代理加载。启用 `WHITELIST` 后可按 `/用户名/` 或 `/用户名/项目名/` 放行。自定义域名和外部 CDN 不走代理。

Pages 由第三方发布，脚本在隔离的沙箱中运行。请勿在页面中输入令牌或密码。语言和主题等偏好仅保留到刷新为止。表单提交、Service Worker、外部 API 和部分动态路由可能无法使用。

### 浏览公开仓库

在完整仓库地址前加上代理域名和斜杠，或在首页选择「仓库主页」示例。

```text
https://gh-proxy.gdpicp.top/https://github.com/4KAForever11/gh-proxy-next
```

支持只读浏览仓库首页、README、目录、代码、提交、Issues、PR 和 Releases 的静态内容。点击文件进入预览，点击 Raw 获取原文件。直接粘贴原有 blob 链接仍返回 raw 文件。顶部 ZIP 下载默认分支源码。

页面不运行上游脚本，不转发登录凭据。动态菜单、部分评论和外部图片可能不可用。登录、搜索、评论和修改操作请到 GitHub 官网完成。仍不支持 `git push`。

### 浏览作者主页

在完整的 GitHub 作者或组织主页地址前加上代理域名和斜杠，或在首页选择「作者主页」示例。

```text
https://gh-proxy.gdpicp.top/https://github.com/4KAForever11
```

只读展示头像、简介、置顶仓库、成就和仓库列表，顶部的 Repositories / Stars / Followers / Following 标签页以及主页里的仓库链接都会留在代理内。同样不运行上游脚本，登录与修改操作请到 GitHub 官网完成。`/settings`、`/notifications` 等 GitHub 保留路径不会被当作作者主页。

## 使用个人令牌查看公开主页概览

在加速站首页输入仓库或作者的主页地址，例如 `https://github.com/4KAForever11/gh-proxy-next` 或 `https://github.com/4KAForever11`。展开 **访问设置 · GitHub 令牌**，粘贴细粒度令牌，点 **查看主页概览**。每次查看都要重新输入。普通的「生成链接」和「复制」不会携带令牌。

概览通过 GitHub REST API 获取仓库简介、默认分支、统计和根目录，或作者简介及最近更新的最多 100 个公开仓库。后续目录和网页链接仍使用普通代理。个人令牌使用账户的 API 配额，通常每小时 5,000 次请求，仍受个人配额和次级限流约束。遇到限制请稍后再试。详见 [GitHub 的限流说明](https://docs.github.com/zh/rest/using-the-rest-api/rate-limits-for-the-rest-api)。

### 申请细粒度令牌

1. 登录 GitHub，打开[新建细粒度令牌](https://github.com/settings/personal-access-tokens/new)，也可从 **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token** 进入。
2. 在 **Token name** 填写用途，在 **Expiration** 选择较短有效期，**Resource owner** 选自己的账号。
3. **Repository access** 选 **Public repositories**，保留默认只读权限，无需私有仓库、写入或额外账户权限。
4. 点击 **Generate token**，将以 `github_pat_` 开头的令牌填入上面的专用输入框。请勿放进网址、截图或问题报告。不再使用或怀疑泄露时，立即在[令牌管理页](https://github.com/settings/personal-access-tokens)删除。参见 [GitHub 官方教程](https://docs.github.com/zh/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)。

**隐私提醒**　令牌通过 HTTPS 请求头交给当前站点的 Worker，再用于访问 `api.github.com`。本项目提交后清空输入框，不主动记录令牌，不写入浏览器存储或共享缓存。站点运营者仍可能读取令牌。只在可信站点使用，担心隐私时请先[自行部署](#快速部署)。网页令牌与自动部署使用的 Cloudflare 令牌相互独立。

## 快速部署

### 方式一：复制 `index.js`（零工具，最快）

仓库根目录的 [index.js](./index.js) 是从 `src/` 打包生成的**单文件 Worker**，没有外部运行时依赖。按以下步骤部署。

1. 打开 [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) → **创建** → **Start with Hello World!**
2. 删掉示例代码，把 [index.js](./index.js) 的全部内容粘进去 → **Deploy**
3. 需要自定义时，在 **Settings → Variables** 里加环境变量（见下方「配置」）
4. 访问 `https://你的域名/healthz`，看到 `{"ok":true,...}` 即成功

> `index.js` 是构建产物，由 `npm run bundle` 从 `src/` 生成。不要在它上面手改：改逻辑请改 `src/`，再重新打包。

### 方式二：Wrangler（推荐长期维护）

```bash
git clone https://github.com/4KAForever11/gh-proxy-next.git
cd gh-proxy-next
npm install
npx wrangler login      # 或者设置 CLOUDFLARE_API_TOKEN
npm run deploy
```

部署完成后 Wrangler 会打印形如 `https://gh-proxy-next.<account>.workers.dev` 的地址。

### 方式三：GitHub Actions（打 tag 自动部署）

在 **Settings → Secrets and variables → Actions** 里加上 `CLOUDFLARE_API_TOKEN` 和 `CLOUDFLARE_ACCOUNT_ID`，之后打 tag 就会自动跑测试并发布：

```bash
git tag v2.0.1 && git push --tags
```

也可以在 **Actions → Deploy → Run workflow** 手动触发。没有配置 Secret 时，这个工作流只会输出一条 `CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID missing; skipping deploy` 的提示，不会报失败。

### 绑定自定义域名

**Settings → Domains & Routes → Add custom domain**，填 `gh.example.com` 即可。绑了自定义域名之后，建议把 `PREFIX` 也设置成子路径（例如 `/gh/`），避免和站点其它路由冲突。

## 访客统计

首页在「本项目源码」上方显示累计访客数。两种部署方式使用独立的计数，切换时数据不会合并。

- **直接粘贴单文件**（无 `VISITORS` 绑定）时，浏览器请求不蒜子（`cdn.busuanzi.cc`）的站点累计 UV。第三方可见访客 IP、浏览器请求头和站点首页地址。请求不携带 Cookie、来源页、查询参数或下载链接。统计服务被拦截或不可用时隐藏该行。
- **使用仓库的 Wrangler 配置**时，SQLite Durable Object `VisitorCounter` 通过 `VISITORS` 绑定提供站内统计，不请求第三方。浏览器在 localStorage 中保存随机 UUID，计数表按域名和挂载路径长期保存标识和序号。清除站点数据或更换浏览器会重新计数。禁用本地存储时不统计。

## 配置

可以在 `wrangler.jsonc` 的 `vars` 或控制台的 Variables 中设置以下环境变量。表中的默认值来自仓库的 Wrangler 配置。直接粘贴单文件时，未设置的 `VERSION` 显示为 `dev`。

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PREFIX` | `/` | 挂载路径。设为 `/gh/` 后，链接是 `https://域名/gh/https://github.com/...` |
| `WHITELIST` | 空 | 逗号分隔的仓库路径白名单，命中任意一项才放行，例如 `/owner/repo/, /owner2/` |
| `UPSTREAM_TIMEOUT_MS` | `0` | 上游超时（毫秒），`0` 表示不限制，避免大文件下载被中途掐断 |
| `MAX_REDIRECTS` | `8` | 最多跟随多少次重定向（1–20） |
| `VERSION` | `2.0.0` | 只用于 `/healthz` 和页面页脚展示 |
| `提交` | 空 | 部署工作流传入提交 SHA，用于标识构建版本 |

白名单示例：

```jsonc
// wrangler.jsonc
"vars": {
  "WHITELIST": "/cloudflare/workerd/, /microsoft/vscode/"
}
```

不在白名单里的仓库会返回 `403`，并给出说明页。

## 使用

### 下载 release / 源码包

```bash
# Windows
curl -L -O "https://你的域名/https://github.com/cli/cli/releases/download/v2.40.0/gh_2.40.0_windows_amd64.zip"

# Linux / macOS
curl -L -o app.tar.gz "https://你的域名/https://github.com/o/r/archive/refs/tags/v1.0.0.tar.gz"
```

`curl -C -` 断点续传、浏览器的多线程下载器（Range 请求）都能用，代理会透传 `Range` / `If-Range` / `ETag`。

### git clone

```bash
git clone https://你的域名/https://github.com/octocat/Hello-World.git
```

访问私有仓库时，只使用自己控制或信任的代理。在 Git 提示输入密码时提供访问令牌，避免令牌出现在命令历史和仓库的远程地址中。

```bash
git clone https://你的用户名@你的域名/https://github.com/owner/private-repo.git
```

Git 使用独立的身份验证。普通下载请求里的凭据一律丢弃。

### 健康检查

```bash
curl https://你的域名/healthz
# {"ok":true,"name":"gh-proxy-next","version":"2.0.0","commit":null,"prefix":"/","time":"..."}
```

## 开发

```bash
npm install
npm test          # 用 node:test 运行本地测试
npm run check     # wrangler deploy --dry-run，检查打包体积与配置
npm run bundle    # 重新生成根目录 index.js（单文件版）
npx wrangler dev  # 本地跑起来，默认 http://127.0.0.1:8787
```

目录结构：

```
index.js      单文件构建产物（npm run bundle 生成，直接粘进控制台用）
src/
  index.js    Worker 入口，导出 { fetch }
  app.js      路由：落地页 / healthz / 代理分发 / 错误页
  router.js   URL 解析与域名白名单
  web.js      只读仓库 / 作者主页及静态资源代理
  overview.js 使用一次性提交的令牌请求公开主页数据
  repository-controls.js  只读导航、文档标签和目录
  repository-details.js   提交信息与仓库侧栏
  visitors.js 访客统计
  config.js   环境变量与默认值
  proxy.js    上游请求、重定向跟随、头过滤、流式回传
  pages.js    HTML/CSS 模板（落地页、错误页）
scripts/
  bundle.mjs  把 src/ 打包成根目录的单文件 index.js
  smoke.mjs   线上自检：healthz / 落地页 / ZIP / Range / CORS / 错误页
test/
  router.test.js  链接形态解析
  proxy.test.js   上游行为（重定向、鉴权、Range、重试）
  app.test.js     路由与状态码
  repository-details.test.js  仓库元数据、导航和徽章
  visitors.test.js            访客统计
```

改动代理行为时，请同时补 `test/` 里的用例：`router.js` 的解析规则是整个项目的安全边界。改了 `src/` 记得跑一次 `npm run bundle`，否则粘出去的单文件版还是旧代码。

### 本地验证清单

1. `npm test` 全绿；
2. `npm run check` 打包成功；
3. `wrangler dev` 后依次试：落地页、`/healthz`、`归档` 下载、`原始` 文件、`Range` 请求、`git clone`；
4. 部署后把 `https://你的域名/healthz` 的 `version` 与提交对应上。

## 安全说明

- **只放行 GitHub 自有域名**（`github.com`、`codeload.github.com`、`raw.githubusercontent.com`、`gist*`、`release-assets.githubusercontent.com`、`objects.githubusercontent.com` 等），不是通用反向代理，不会变成 SSRF 跳板；
- 重定向在服务端跟随，每一跳都会重新校验域名，跳到白名单外的地址直接中止；
- 不回传 `set-cookie`、`content-security-policy`、`strict-transport-security` 等对代理源站无意义的响应头；
- 不转发 `cookie`、`cf-*`、`x-forwarded-*`。只有 Git 请求和专用概览接口使用身份验证。概览接口只请求固定的 GitHub API 路径，不跟随重定向。
- 请求体以流的形式转发，`git clone` 不会被整包读进内存。

## 和原版的差异

| | 原版 | gh-proxy-next |
| --- | --- | --- |
| 代码形态 | Service Worker 风格 `addEventListener` | ES Module `export default { fetch }` |
| 依赖 | 需要打包工具 | 零依赖，`src/` 直接部署 |
| 部署门槛 | 需要打包工具 | 复制根目录的 `index.js` 即可上线，或 `npm run deploy` |
| 无法识别的链接 | 回落到静态站，返回裸 `未找到` | 带说明的错误页，列出支持的链接形态 |
| 域名白名单 | 无（可被当作开放代理） | 仅 GitHub 域名 + 每跳校验 |
| jsDelivr | 有开关 | 移除（体积上限 / release 不支持，容易 404） |
| 请求头 | 全量转发 | 白名单转发 |
| 重定向 | 递归 `proxy()` | 服务端跟随 + 跳数上限 + 断连重试 |
| 测试 / CI | 无 | `node:test` + GitHub Actions |
| 落地页 | 单行输入框 | 校验、示例、健康状态、深浅色、中英切换 |

原版的链接格式完全兼容：`https://域名/https://github.com/...`、`https://域名/?q=https://github.com/...`（会自动 301 到新格式）都还能用。

## 常见问题

**Q：部署后打开域名是一张英文/中文说明页，不是 404，正常吗？**
正常，那是落地页。把 GitHub 链接粘进去，或者在地址栏里按 `https://域名/https://github.com/...` 拼接。

**Q：旧站点访问仓库主页仍返回 400 怎么办？**
更新根目录的 `index.js` 并重新部署 Worker。仓库浏览无需额外绑定。

**Q：`index.js` 和 `src/` 我应该改哪个？**
改 `src/`。根目录的 `index.js` 是 `npm run bundle` 从 `src/` 打包出来的单文件版，只是为了「复制粘贴就能部署」；手改它会在下次打包时被覆盖。

**Q：下载速度慢？**
Worker 只做转发，速度取决于 Cloudflare 到 GitHub CDN 的链路。本地实测过同一台机器直连 `release-assets.githubusercontent.com` 与走代理速度一致，差别在链路而不在代理。

**Q：能代理 GitLab / Gitee 吗？**
不能。白名单是硬编码的 GitHub 域名，这是故意的安全设计。需要别的站点请 fork 后改 `src/router.js` 的 `ALLOWED_HOSTS`。

**Q：免费额度够用吗？**
用量取决于访客数和访问内容。一次仓库浏览可能触发多次页面、样式和图片请求。请对照 Cloudflare 控制台中的实际用量和套餐配额评估。

## 致谢与许可

- 原始项目：[hunshcn/gh-proxy](https://github.com/hunshcn/gh-proxy)（MIT），本项目的链接格式与思路来源于它；
- 本项目：[MIT](./LICENSE)，版权归 2020 hunshcn 与 2026 gh-proxy-next contributors。

如果这个项目帮你省了时间，点个 star 吧。
