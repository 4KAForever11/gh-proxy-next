# 安全策略

## 设计边界

`gh-proxy-next` 是一个**只读的 GitHub 下载加速器**，不是通用反向代理。以下限制是刻意的，不要当作 bug 报告：

- 只允许访问 GitHub 自有域名（见 `src/router.js` 的 `ALLOWED_HOSTS`），其它域名在发起请求之前就被拒绝；
- 重定向在服务端跟随，每一跳都重新校验域名，跳出白名单立即中止；
- 不回传 `set-cookie` / `content-security-policy` / `strict-transport-security`；
- 不转发 `cookie`、`cf-*`、`x-forwarded-*`；`authorization` 只对 git 请求透传；
- 不支持 `git push`。

## 报告漏洞

请**不要**开公开 issue。用 GitHub 的 [Private vulnerability reporting](../../security/advisories/new)，或在仓库 Security 页面点 **Report a vulnerability**。

报告里请包含：

1. 受影响的版本 / 提交；
2. 复现步骤（能直接 `curl` 复现最好）；
3. 影响面（能否 SSRF、能否读到其它仓库、能否放大流量）；
4. 你希望的修复窗口。

我们会在 7 天内确认，修复后发布 patch 版本并在 CHANGELOG 里注明（不公开利用细节）。

## 已知的非问题

| 报告 | 结论 |
| --- | --- |
| 「可以代理任意 GitHub 仓库」 | 这是功能。需要限制仓库请配置 `WHITELIST` |
| 「下载速度不快」 | Worker 只做转发，瓶颈是 Cloudflare ↔ GitHub CDN 链路 |
| 「仓库网页无法登录或提交表单」 | 仓库页面仅用于公开内容的只读浏览，不转发凭据或执行上游脚本 |
| 「带上 token 能 clone 私有库」 | 预期行为，token 由使用者自己提供，代理不存储任何凭据 |
