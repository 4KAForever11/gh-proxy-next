# 贡献指南

## 提交前

```bash
npm install
npm test
npm run check
```

三件事必须全绿：单元测试、打包（`wrangler deploy --dry-run`）、`git diff` 里没有意外文件。

## 分支与提交

- 从 `main` 切分支：`feat/xx`、`fix/xx`、`docs/xx`；
- 提交信息用 [Conventional Commits](https://www.conventionalcommits.org/)：`fix(proxy): 保留 Range 头`；
- 一个 PR 只做一件事，尽量小于 400 行 diff。

## 改代理逻辑时

`src/router.js` 的解析规则是整个项目的安全边界，任何改动都必须满足：

1. **只放行 GitHub 自有域名**——新增域名要能说明它为什么不能用来打内网（不要加通用 CDN、不要加 `*.githubusercontent.com` 这种通配）；
2. **保持既有链接兼容**——`/https://github.com/...`、`?q=`、blob 自动转 raw 都要继续可用；
3. **补测试**：`test/router.test.js` 里加解析用例，`test/proxy.test.js` 里加重定向/鉴权用例；
4. 不要引入运行时依赖，Worker 包的体积是产品的一部分。

## 改页面时

`src/pages.js` 里是纯字符串模板，没有前端框架，也没有构建步骤。请保证：深色模式可用、移动端不横向滚动、文案是中文优先（英文可折叠）。

## 报告问题

用 [Bug 反馈模板](.github/ISSUE_TEMPLATE/bug_report.yml)。请附上：

- 你贴进去的原始链接（脱敏后的）；
- `curl -sS https://你的域名/healthz` 的输出；
- 完整的响应头和状态码（`curl -sS -D - -o /dev/null "<链接>"`）。

## 发布

维护者打 tag 即发布：

```bash
npm version patch        # 或 minor / major
git push --follow-tags
```

`deploy.yml` 会在 tag 上自动部署到 Cloudflare Workers，并把 `VERSION` / `COMMIT` 注入线上实例。
