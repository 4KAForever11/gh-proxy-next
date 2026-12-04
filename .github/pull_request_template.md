## 这个 PR 做了什么

<!-- 一句话说清改动和动机 -->

## 类型

- [ ] 修复 bug（`fix`）
- [ ] 新功能（`feat`）
- [ ] 重构 / 性能（`refactor` / `perf`）
- [ ] 文档 / CI / 配置（`docs` / `chore`）

## 自查清单

- [ ] `npm test` 全绿
- [ ] `npm run check` 打包成功
- [ ] 改了 `src/router.js` 的话补了 `test/router.test.js` 用例
- [ ] 改了 `src/proxy.js` 的话补了 `test/proxy.test.js` 用例
- [ ] 没有新增运行时依赖
- [ ] 没有把域名白名单扩大成通用代理
- [ ] 保持旧链接兼容：`/https://github.com/...`、`?q=`、blob 自动转 raw

## 验证方式

<!-- 有 wizard 的话写清怎么验：curl 命令 / 截图 / git clone 输出 -->

```bash
# 例如
curl -sS -D - -o /dev/null "http://127.0.0.1:8787/https://github.com/octocat/Hello-World/archive/master.zip"
```

## 相关 issue

Closes #
