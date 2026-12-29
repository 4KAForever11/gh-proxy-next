// @ts-check
/**
 * Server-rendered pages: the landing page, error pages, health endpoint.
 *
 * Everything is self-contained - no external fonts, scripts or images - so the
 * page works in places where GitHub itself is slow or blocked.
 */

/**
 * @param {unknown} value
 * @returns {string}
 */
export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function safeJson(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
}

const SHARED_CSS = `
:root{
  --bg:#f5f7f5;--card:#ffffff;--ink:#11181a;--muted:#5b696c;--line:#dde4e0;
  --accent:#0f766e;--accent-ink:#ffffff;--accent-soft:#e3f3ef;--danger:#b42318;
  --mono:ui-monospace,SFMono-Regular,"SF Mono",Menlo,Consolas,"Liberation Mono",monospace;
  --sans:ui-sans-serif,-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;
  color-scheme:light dark;
}
@media (prefers-color-scheme:dark){
  :root{
    --bg:#0a0f10;--card:#101719;--ink:#e9f0ed;--muted:#94a5a2;--line:#223033;
    --accent:#2dd4bf;--accent-ink:#03211d;--accent-soft:#0d2b28;--danger:#ff8a80;
  }
}
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{
  background:var(--bg);color:var(--ink);font-family:var(--sans);
  -webkit-font-smoothing:antialiased;line-height:1.55;
}
body::before{
  content:"";position:fixed;inset:0;pointer-events:none;z-index:-1;
  background:
    radial-gradient(60rem 30rem at 15% -10%,color-mix(in oklab,var(--accent) 12%,transparent),transparent 70%),
    radial-gradient(40rem 24rem at 100% 0%,color-mix(in oklab,var(--accent) 7%,transparent),transparent 70%);
}
a{color:var(--accent);text-decoration:none}
a:hover{text-decoration:underline;text-underline-offset:3px}
code{font-family:var(--mono);font-size:.92em}
.wrap{width:min(760px,calc(100% - 40px));margin:0 auto;padding:28px 0 56px}
.top{display:flex;align-items:center;justify-content:space-between;gap:16px}
.brand{display:inline-flex;align-items:center;gap:10px;color:var(--ink);font-weight:650;letter-spacing:-.02em}
.brand:hover{text-decoration:none}
.mark{width:30px;height:30px;border-radius:9px;background:var(--accent);color:var(--accent-ink);display:grid;place-items:center;flex:none}
.mark svg{width:17px;height:17px}
.dim{color:var(--muted);font-weight:450}
.top-right{display:flex;align-items:center;gap:10px}
.status{display:inline-flex;align-items:center;gap:7px;font-size:12px;color:var(--muted);border:1px solid var(--line);background:var(--card);padding:5px 10px;border-radius:999px}
.status i{width:7px;height:7px;border-radius:50%;background:#9aa7a4;flex:none}
.status[data-state=ok] i{background:#16a34a;box-shadow:0 0 0 3px color-mix(in oklab,#16a34a 18%,transparent)}
.status[data-state=fail] i{background:#dc2626}
.lang{appearance:none;border:1px solid var(--line);background:var(--card);color:var(--muted);font:inherit;font-size:12px;padding:5px 10px;border-radius:999px;cursor:pointer}
.lang:hover{color:var(--ink)}
main{padding-top:clamp(40px,8vw,76px)}
.eyebrow{font-family:var(--mono);font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--accent);margin:0 0 14px}
h1{font-size:clamp(34px,7vw,54px);line-height:1.05;letter-spacing:-.035em;margin:0 0 16px;font-weight:680}
.lede{font-size:clamp(15px,2.4vw,17px);color:var(--muted);margin:0 0 30px;max-width:36em}
.field{display:flex;gap:10px;padding:8px;background:var(--card);border:1px solid var(--line);border-radius:14px;box-shadow:0 1px 2px rgba(0,0,0,.03),0 12px 32px -24px rgba(0,0,0,.35)}
.field:focus-within{border-color:color-mix(in oklab,var(--accent) 55%,var(--line));box-shadow:0 0 0 4px color-mix(in oklab,var(--accent) 12%,transparent)}
.field input{flex:1;min-width:0;border:0;background:transparent;color:var(--ink);font-family:var(--mono);font-size:13.5px;padding:11px 10px;outline:none}
.field input::placeholder{color:color-mix(in oklab,var(--muted) 70%,transparent)}
.primary{appearance:none;border:0;background:var(--accent);color:var(--accent-ink);font:inherit;font-weight:600;font-size:14px;padding:11px 18px;border-radius:9px;cursor:pointer;white-space:nowrap;transition:filter .15s ease,transform .15s ease}
.primary:hover{filter:brightness(1.06)}
.primary:active{transform:translateY(1px)}
.hint{min-height:1.5em;margin:10px 2px 0;font-size:13px;color:var(--muted)}
.hint[data-kind=error]{color:var(--danger)}
#settings{font-size:14px}
#settings summary{cursor:pointer;color:var(--accent);width:fit-content;font-weight:600}
#settings label{display:block;margin:14px 0 6px}
#settings .fine{font-size:13px}
#overview{overflow-wrap:anywhere;font-size:14px}
#overview h2{font-size:18px;color:var(--ink);letter-spacing:0;text-transform:none}
#overview nav{display:flex;gap:14px;flex-wrap:wrap;margin:10px 0}
#overview ul{list-style:none;max-height:420px;overflow:auto;padding:0;margin:12px 0 0}
#overview li{padding:7px 0;border-top:1px solid var(--line)}
.result{margin-top:22px;border:1px solid var(--line);background:var(--card);border-radius:14px;padding:16px 16px 14px}
.result-head{display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:12px;color:var(--muted);margin-bottom:10px}
.tag{font-family:var(--mono);font-size:10.5px;letter-spacing:.08em;text-transform:uppercase;color:var(--accent);background:var(--accent-soft);padding:3px 8px;border-radius:999px}
.result-row{background:color-mix(in oklab,var(--bg) 72%,var(--card));border:1px solid var(--line);border-radius:9px;padding:11px 12px;overflow:auto}
.result-row code{white-space:nowrap;font-size:12.5px}
.result-actions{display:flex;gap:8px;margin-top:12px}
.ghost{appearance:none;display:inline-flex;align-items:center;justify-content:center;gap:6px;border:1px solid var(--line);background:transparent;color:var(--ink);font:inherit;font-size:13px;padding:7px 14px;border-radius:8px;cursor:pointer}
.ghost:hover{border-color:color-mix(in oklab,var(--accent) 45%,var(--line));color:var(--accent);text-decoration:none}
.fine{font-size:12px;color:var(--muted);margin:10px 0 0}
section{margin-top:clamp(36px,7vw,58px)}
h2{font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);font-weight:600;margin:0 0 14px}
.chips{display:flex;flex-wrap:wrap;gap:8px}
.chip{appearance:none;border:1px solid var(--line);background:var(--card);color:var(--ink);font:inherit;font-size:12.5px;padding:7px 12px;border-radius:999px;cursor:pointer}
.chip:hover{border-color:color-mix(in oklab,var(--accent) 45%,var(--line));color:var(--accent)}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-top:clamp(34px,6vw,52px)}
.grid article{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px}
.grid h3{margin:0 0 6px;font-size:13.5px;font-weight:620}
.grid p{margin:0;font-size:12.5px;color:var(--muted)}
.clone{border:1px solid var(--line);background:var(--card);border-radius:14px;padding:18px}
.clone h2{margin-bottom:10px}
pre{margin:0;background:color-mix(in oklab,var(--bg) 70%,var(--card));border:1px solid var(--line);border-radius:9px;padding:12px;overflow:auto}
pre code{font-size:12.5px;white-space:pre}
.clone p{font-size:12.5px;color:var(--muted);margin:10px 0 0}
footer{margin-top:56px;padding-top:18px;border-top:1px solid var(--line);display:flex;flex-wrap:wrap;gap:8px 16px;justify-content:space-between;color:var(--muted);font-size:12px}
.repo,.visitors{margin:12px 0 0;text-align:center;color:var(--muted);font-size:12px}
.visitors strong{color:var(--ink);font-variant-numeric:tabular-nums}
.visitors:not([hidden]) + .repo{margin-top:4px}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
@media(max-width:640px){
  .grid{grid-template-columns:1fr}
  .field{flex-direction:column}
  .primary{width:100%}
  .wrap{width:calc(100% - 28px);padding-top:18px}
}
`;

const MARK_SVG = `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7.5 16.5 16.5 7.5M9.5 7.5h7v7" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

/**
 * @param {string} prefix
 * @param {string} version
 * @param {boolean} [hasCounter]
 * @returns {string}
 */
export function landingPage(prefix, version, hasCounter = false) {
  const prefixJson = safeJson(prefix);
  const versionHtml = escapeHtml(version);
  const year = new Date().getUTCFullYear();

  // The client script is written with single quotes so that it can live inside
  // this template literal without escaping every interpolation.
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>GitHub 仓库与文件加速 · gh-proxy-next</title>
<meta name="description" content="GitHub 作者主页、仓库页面、Release 附件、源码包、raw 文件与 git clone 的加速代理，部署在 Cloudflare Workers。">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='9' fill='%230f766e'/%3E%3Cpath d='M10 22 22 10M13 10h9v9' stroke='white' stroke-width='2.6' stroke-linecap='round' stroke-linejoin='round' fill='none'/%3E%3C/svg%3E">
<style>${SHARED_CSS}</style>
</head>
<body>
<div class="wrap">
  <header class="top">
    <a class="brand" href="${escapeHtml(prefix)}">
      <span class="mark">${MARK_SVG}</span>
      <span>gh-proxy<span class="dim">/next</span></span>
    </a>
    <div class="top-right">
      <span class="status" id="status" data-state="checking"><i></i><span id="statusText" data-i18n="status.checking">检测中</span></span>
      <button class="lang" id="lang" type="button" aria-label="Switch language">EN</button>
    </div>
  </header>

  <main>
    <p class="eyebrow" data-i18n="eyebrow">Cloudflare Workers · 开源</p>
    <h1 data-i18n="title">GitHub 仓库与文件加速</h1>
    <p class="lede" data-i18n="lede">浏览公开仓库、作者主页和 GitHub Pages，下载 Release 附件与源码，支持 raw 文件和 git clone。</p>

    <form id="form" novalidate>
      <label class="sr-only" for="url">GitHub URL</label>
      <div class="field">
        <input id="url" name="url" type="text" inputmode="url" autocomplete="off" spellcheck="false"
               data-i18n-placeholder="placeholder"
               placeholder="https://github.com/owner/repo">
        <button type="submit" class="primary" data-i18n="action.generate">生成链接</button>
      </div>
      <p class="hint" id="hint" role="status" aria-live="polite"></p>
    </form>

    <details id="settings">
      <summary data-i18n="settings">访问设置 · GitHub 令牌</summary>
      <p class="fine" data-i18n="privacy"></p>
      <p class="fine"><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer" data-i18n="create"></a></p>
      <form id="tokenForm" autocomplete="off">
        <label for="pat" data-i18n="pat">一次性使用细粒度令牌</label>
        <div class="field">
          <input id="pat" type="password" autocomplete="off" spellcheck="false" maxlength="266" required placeholder="github_pat_…">
          <button type="submit" class="primary" data-i18n="browse">查看主页概览</button>
        </div>
      </form>
      <p class="hint" id="apiStatus" role="status"></p>
    </details>
    <section id="overview" class="result" hidden aria-live="polite"></section>

    <section id="result" class="result" hidden aria-live="polite">
      <div class="result-head"><span data-i18n="result.ready">加速链接已生成</span><span class="tag" id="mode"></span></div>
      <div class="result-row"><code id="out"></code></div>
      <div class="result-actions">
        <button id="copy" class="ghost" type="button" data-i18n="action.copy">复制</button>
        <a id="open" class="ghost" target="_blank" rel="noopener noreferrer" data-i18n="action.open">打开</a>
      </div>
      <p class="fine" data-i18n="result.tip">也可以直接把它交给 aria2、curl 或浏览器下载。</p>
    </section>

    <section class="examples">
      <h2 data-i18n="examples.title">试试这些</h2>
      <div class="chips" id="chips">
        <button class="chip" type="button" data-url="https://github.com/4KAForever11/gh-proxy-next" data-i18n="examples.repo">仓库主页</button>
        <button class="chip" type="button" data-url="https://github.com/4KAForever11" data-i18n="examples.profile">作者主页</button>
        <button class="chip" type="button" data-url="https://4kaforever11.github.io/rust-dns-tool/">GitHub Pages</button>
        <button class="chip" type="button" data-url="https://github.com/cli/cli/releases/download/v2.40.0/gh_2.40.0_windows_amd64.zip" data-i18n="examples.release">Release 附件</button>
        <button class="chip" type="button" data-url="https://github.com/octocat/Hello-World/archive/refs/heads/master.zip" data-i18n="examples.archive">源码包</button>
        <button class="chip" type="button" data-url="https://raw.githubusercontent.com/octocat/Hello-World/master/README" data-i18n="examples.raw">raw 文件</button>
        <button class="chip" type="button" data-url="https://github.com/octocat/Hello-World/blob/master/README" data-i18n="examples.blob">blob 页面</button>
      </div>
    </section>

    <section class="grid">
      <article>
        <h3 data-i18n="features.stream.title">流式转发</h3>
        <p data-i18n="features.stream.body">不落地、不改写内容，支持 Range 断点续传和大文件。</p>
      </article>
      <article>
        <h3 data-i18n="features.clone.title">git clone</h3>
        <p data-i18n="features.clone.body">支持 smart HTTP 克隆，公开与私有仓库都能走代理。</p>
      </article>
      <article>
        <h3 data-i18n="features.hosts.title">只代理 GitHub</h3>
        <p data-i18n="features.hosts.body">严格白名单，不会变成开放代理；不保存任何链接或凭据。</p>
      </article>
    </section>

    <section class="clone">
      <h2 data-i18n="clone.title">命令行克隆</h2>
      <pre><code id="cloneCmd"></code></pre>
      <p data-i18n="clone.private">私有仓库把 token 放在代理域名前：https://TOKEN@…/https://github.com/owner/repo.git</p>
    </section>
  </main>

  <footer>
    <span>MIT · <span data-i18n="footer.based">基于</span> <a href="https://github.com/hunshcn/gh-proxy" rel="noopener noreferrer">hunshcn/gh-proxy</a></span>
    <span>v${versionHtml} · ${year}</span>
  </footer>
  <p class="visitors" hidden><span data-i18n="footer.visitors">累计访客</span> · <strong id="visitor-count"></strong></p>
  <p class="repo"><span data-i18n="footer.repo">本项目源码</span> · <a href="https://github.com/4KAForever11/gh-proxy-next" rel="noopener noreferrer">4KAForever11/gh-proxy-next</a></p>
</div>
<script>
(function () {
  var PREFIX = ${prefixJson};
  // file: previews and sandboxed iframes report a null origin; fall back to a
  // placeholder so the copyable command never turns into a file:// clone.
  var ORIGIN = /^https?:$/.test(location.protocol) ? location.origin : 'https://your-domain.example';
  var HOSTS = ['github.com','codeload.github.com','raw.githubusercontent.com','gist.githubusercontent.com','gist.github.com','release-assets.githubusercontent.com','objects.githubusercontent.com','github-releases.githubusercontent.com'];
  var STORE_KEY = 'gh-proxy-next:lang';
  // Single-segment github.com paths that are GitHub pages, not user profiles.
  var PROFILE_RESERVED = 'about account admin api apps authentication blog business careers changelog chat codespaces collections community compare contact copilot customer-stories dashboard dashboard-feed developer developers docs download downloads education enterprise events explore features feedback gist gists home hovercards integrations issues join login logout marketplace mobile new notifications oauth open-source organizations orgs packages pages partners password_reset pricing privacy products profile pulls readme releases resources search security sessions settings signin signout signup site solutions sponsors stars status support team teams terms topics training trending trust-center users watching webhooks welcome why-github workspace'.split(' ');
  var I18N = {
    zh: {
      settings:'访问设置 · GitHub 令牌',create:'申请令牌（仅选公开仓库，保留默认只读权限）',
      privacy:'网页限流时，可用个人 API 配额查看上方仓库或作者主页的概览。本站会将令牌转发给 GitHub，用后清空。请仅在可信或自建站点使用。下载无需令牌。',
      pat:'细粒度个人访问令牌（仅本次）',browse:'查看主页概览',loading:'正在读取 GitHub API…',
      secure:'请在 HTTPS 站点使用令牌。',rootOnly:'请在上方输入 GitHub 仓库或作者主页地址。',
      api401:'请检查细粒度令牌的格式和有效期。',api403:'访问被拒绝，请检查权限、站点白名单或稍后重试。',
      api404:'未找到公开仓库或作者。',api429:'个人 API 请求也已限流，请稍后再试。',apiError:'暂时无法读取 GitHub API，请稍后重试。',
      apiDone:'已清空令牌。下方链接使用普通代理，仍可能遇到网页限流。',files:'根目录',recent:'最近更新的公开仓库',
      followers:'关注者',repos:'公开仓库',empty:'暂无内容',zip:'下载 ZIP',
      'status.checking':'检测中','status.ok':'服务正常','status.fail':'状态未知',
      'eyebrow':'Cloudflare Workers · 开源','title':'GitHub 仓库与文件加速',
      'lede':'浏览公开仓库、作者主页和 GitHub Pages，下载 Release 附件与源码，支持 raw 文件和 git clone。',
      'placeholder':'https://github.com/owner/repo',
      'action.generate':'生成链接','result.ready':'加速链接已生成','action.copy':'复制','action.open':'打开',
      'result.tip':'也可以直接把它交给 aria2、curl 或浏览器下载。',
      'examples.repo':'仓库主页','examples.profile':'作者主页','mode.page':'仓库网页','mode.profile':'PROFILE','examples.title':'试试这些','examples.release':'Release 附件','examples.archive':'源码包','examples.raw':'raw 文件','examples.blob':'blob 页面',
      'features.stream.title':'流式转发','features.stream.body':'不落地、不改写内容，支持 Range 断点续传和大文件。',
      'features.clone.title':'git clone','features.clone.body':'支持 smart HTTP 克隆，公开与私有仓库都能走代理。',
      'features.hosts.title':'只代理 GitHub','features.hosts.body':'严格白名单，不会变成开放代理；不保存任何链接或凭据。',
      'clone.title':'命令行克隆','clone.private':'私有仓库把 token 放在代理域名前：https://TOKEN@…/https://github.com/owner/repo.git',
      'footer.based':'基于','footer.visitors':'累计访客','footer.repo':'本项目源码',
      'err.empty':'先粘贴一个 GitHub 链接。','err.invalid':'这不是一个有效的链接。',
      'mode.pages':'PAGES','err.host':'请输入 GitHub 或 GitHub Pages（用户名.github.io）链接。',
      'err.page':'请粘贴公开仓库、作者主页、目录、发布页或文件链接。',
      'err.push':'不支持 push，只提供只读代理。','err.generic':'生成失败，请检查链接。',
      'copied':'已复制','copy.failed':'复制失败，请手动选择。','mode.asset':'RELEASE','mode.archive':'ARCHIVE','mode.raw':'RAW','mode.git':'GIT','mode.gist':'GIST','mode.other':'LINK'
    },
    en: {
      settings:'Access settings · GitHub token',create:'Create a token (public repositories only, default read access)',
      privacy:'When web pages are rate-limited, use your API quota for an overview of the repository or profile above. This site forwards your token to GitHub and clears it after use. Only use a trusted or self-hosted site. Downloads need no token.',
      pat:'Fine-grained personal access token (one use)',browse:'View overview',loading:'Loading from GitHub API…',
      secure:'Tokens require HTTPS.',rootOnly:'Enter a GitHub repository or profile URL above.',
      api401:'Check your fine-grained token and its expiration.',api403:'Access denied. Check permissions and the site allowlist, or try again later.',
      api404:'Public repository or profile not found.',api429:'API rate limit reached. Please try again later.',apiError:'GitHub API unavailable. Try again later.',
      apiDone:'Token cleared. Links below use the regular proxy and may still be rate-limited.',files:'Root directory',recent:'Recently updated public repositories',
      followers:'followers',repos:'public repositories',empty:'No entries',zip:'Download ZIP',
      'status.checking':'checking','status.ok':'operational','status.fail':'unknown',
      'eyebrow':'Cloudflare Workers · open source','title':'GitHub repository & file proxy',
      'lede':'Browse public repositories, profiles and GitHub Pages. Download releases, source archives and raw files, or use git clone.',
      'placeholder':'https://github.com/owner/repo',
      'action.generate':'Get link','result.ready':'Your accelerated link','action.copy':'Copy','action.open':'Open',
      'result.tip':'Paste it into aria2, curl or any browser.',
      'examples.repo':'Repository','examples.profile':'Profile','mode.page':'REPO','mode.profile':'PROFILE','examples.title':'Try one','examples.release':'Release asset','examples.archive':'Source archive','examples.raw':'Raw file','examples.blob':'Blob page',
      'features.stream.title':'Streamed','features.stream.body':'No buffering or rewriting. Range requests and large files work.',
      'features.clone.title':'git clone','features.clone.body':'Smart HTTP cloning, public and private repositories.',
      'features.hosts.title':'GitHub only','features.hosts.body':'Strict allowlist. Not an open proxy, no links or credentials stored.',
      'clone.title':'Clone from the command line','clone.private':'Private repositories: put the token before the proxy host: https://TOKEN@…/https://github.com/owner/repo.git',
      'footer.based':'based on','footer.visitors':'Unique visitors','footer.repo':'Project source',
      'err.empty':'Paste a GitHub link first.','err.invalid':'That is not a valid URL.',
      'mode.pages':'PAGES','err.host':'Enter a GitHub or GitHub Pages (username.github.io) URL.',
      'err.page':'Enter a public repository, profile, directory, release or file URL.',
      'err.push':'Push is not supported; this proxy is read-only.','err.generic':'Could not build the link. Check the URL.',
      'copied':'Copied','copy.failed':'Copy failed — select it manually.','mode.asset':'RELEASE','mode.archive':'ARCHIVE','mode.raw':'RAW','mode.git':'GIT','mode.gist':'GIST','mode.other':'LINK'
    }
  };

  var lang = 'zh';
  var statusState = 'checking';
  try { var saved = localStorage.getItem(STORE_KEY); if (saved === 'en' || saved === 'zh') lang = saved; } catch (e) {}

  function t(key) { return (I18N[lang] && I18N[lang][key]) || I18N.zh[key] || key; }

  function applyLang() {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n]'), function (el) {
      el.textContent = t(el.getAttribute('data-i18n'));
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n-placeholder]'), function (el) {
      el.setAttribute('placeholder', t(el.getAttribute('data-i18n-placeholder')));
    });
    document.getElementById('lang').textContent = lang === 'zh' ? 'EN' : '中文';
    var modeEl = document.getElementById('mode');
    if (modeEl && modeEl.getAttribute('data-mode')) {
      modeEl.textContent = t('mode.' + modeEl.getAttribute('data-mode'));
    }
    var statusEl = document.getElementById('status');
    if (statusEl) statusEl.setAttribute('data-state', statusState);
    var statusText = document.getElementById('statusText');
    if (statusText) statusText.textContent = t('status.' + statusState);
  }

  function setStatus(state, text) {
    statusState = state;
    var el = document.getElementById('status');
    el.setAttribute('data-state', state);
    document.getElementById('statusText').textContent = text || t('status.' + state);
  }

  function isProfilePath(pathname) {
    var match = /^\\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?)\\/?$/.exec(pathname);
    return !!match && PROFILE_RESERVED.indexOf(match[1].toLowerCase()) === -1;
  }

  function normalize(value) {
    var v = String(value || '').trim();
    if (!v) throw new Error(t('err.empty'));
    if (v.indexOf(ORIGIN) === 0) v = v.slice(ORIGIN.length);
    if (v.indexOf(PREFIX) === 0) v = v.slice(PREFIX.length);
    if (!/^https?:\\/\\//i.test(v)) v = 'https://' + v.replace(/^\\/+/, '');
    var url;
    try { url = new URL(v); } catch (e) { throw new Error(t('err.invalid')); }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error(t('err.invalid'));
    var host = url.hostname.toLowerCase().replace(/^www\\./, '');
    var pages = /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?\\.github\\.io$/.test(url.hostname);
    if (!pages && HOSTS.indexOf(host) === -1) throw new Error(t('err.host'));
    if (url.username || url.password || url.port) throw new Error(t('err.invalid'));
    if (host === 'github.com') {
      var repoPath = /^\\/[^/]+\\/[^/]+(?:\\/|$)/.test(url.pathname);
      if (!repoPath && !isProfilePath(url.pathname)) throw new Error(t('err.page'));
    }
    url.protocol = 'https:';
    return ORIGIN + PREFIX + url.href;
  }

  function modeFor(href) {
    if (/\\.github\\.io\\//i.test(href)) return 'pages';
    if (/\\/releases\\/(?:latest\\/)?download\\//.test(href)) return 'asset';
    if (/\\/archive\\//.test(href)) return 'archive';
    if (/(?:raw\\.githubusercontent\\.com|\\/blob\\/|\\/raw\\/)/.test(href)) return 'raw';
    if (/(?:info\\/refs|git-upload-pack)/.test(href)) return 'git';
    if (/gist/.test(href)) return 'gist';
    if (/\\/github\\.com\\/[^/?#]+\\/?(?:[?#]|$)/.test(href)) return 'profile';
    return href.includes('://github.com/') ? 'page' : 'other';
  }

  function showResult(link) {
    panel.hidden = true;
    apiStatus.textContent = '';
    document.getElementById('result').hidden = false;
    document.getElementById('out').textContent = link;
    document.getElementById('open').href = link;
    var modeEl = document.getElementById('mode');
    var mode = modeFor(link);
    modeEl.setAttribute('data-mode', mode);
    modeEl.textContent = t('mode.' + mode);
    document.getElementById('copy').textContent = t('action.copy');
  }

  function fail(message) {
    var hint = document.getElementById('hint');
    hint.setAttribute('data-kind', 'error');
    hint.textContent = message;
    document.getElementById('result').hidden = true;
  }

  document.getElementById('form').addEventListener('submit', function (event) {
    event.preventDefault();
    var hint = document.getElementById('hint');
    hint.removeAttribute('data-kind');
    try {
      var link = normalize(document.getElementById('url').value);
      hint.textContent = '';
      showResult(link);
    } catch (error) {
      fail(error.message || t('err.generic'));
    }
  });

  Array.prototype.forEach.call(document.querySelectorAll('.chip'), function (chip) {
    chip.addEventListener('click', function () {
      document.getElementById('url').value = chip.getAttribute('data-url');
      document.getElementById('form').dispatchEvent(new Event('submit', { cancelable: true }));
    });
  });

  document.getElementById('copy').addEventListener('click', function () {
    var text = document.getElementById('out').textContent;
    var button = this;
    function done(ok) {
      button.textContent = ok ? t('copied') : t('copy.failed');
      setTimeout(function () { button.textContent = t('action.copy'); }, 1600);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(false); });
    } else {
      var range = document.createRange();
      range.selectNodeContents(document.getElementById('out'));
      var selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      try { done(document.execCommand('copy')); } catch (e) { done(false); }
    }
  });

  document.getElementById('lang').addEventListener('click', function () {
    lang = lang === 'zh' ? 'en' : 'zh';
    try { localStorage.setItem(STORE_KEY, lang); } catch (e) {}
    applyLang();
    var hint = document.getElementById('hint');
    if (hint.getAttribute('data-kind') === 'error') hint.textContent = '';
  });

  var settings = document.getElementById('settings');
  var tokenInput = document.getElementById('pat');
  var address = document.getElementById('url');
  var panel = document.getElementById('overview');
  var apiStatus = document.getElementById('apiStatus');
  address.addEventListener('input', function () {
    panel.hidden = true;
    apiStatus.textContent = '';
    document.getElementById('result').hidden = true;
  });
  var requested = new URLSearchParams(location.hash.slice(1)).get('overview');
  if (requested && /^\\/[\\w.-]+(?:\\/[\\w.-]+)?$/.test(requested)) {
    address.value = 'https://github.com' + requested;
    settings.open = true;
  }
  window.addEventListener('pagehide', function () { tokenInput.value = ''; });
  settings.addEventListener('toggle', function () {
    if (!settings.open) tokenInput.value = '';
  });

  function renderOverview(path, data) {
    var root = ORIGIN + PREFIX + 'https://github.com' + path;
    var profile = path.split('/').length === 2;
    function add(parent, tag, text, href) {
      var el = document.createElement(tag);
      el.textContent = text;
      if (href) el.href = href;
      parent.appendChild(el);
      return el;
    }
    panel.replaceChildren();
    add(panel, 'h2', path.slice(1) + (data.name ? ' · ' + data.name : ''));
    if (data.description) add(panel, 'p', data.description);
    var stats = profile ? [data.repos + ' ' + t('repos'), data.followers + ' ' + t('followers')]
      : [data.branch, data.language, data.stars + ' stars', data.forks + ' forks'];
    add(panel, 'p', stats.filter(Boolean).join(' · '));
    if (!profile) {
      var nav = add(panel, 'nav', '');
      add(nav, 'a', t('zip'), root + '/archive/HEAD.zip');
      add(nav, 'a', 'Releases', root + '/releases');
      add(nav, 'a', 'Issues', root + '/issues');
    }
    add(panel, 'strong', t(profile ? 'recent' : 'files'));
    var list = add(panel, 'ul', '');
    data.items.forEach(function (item) {
      var name = encodeURIComponent(item.name);
      var suffix = profile ? '/' + name : (item.dir ? '/tree/' : '/raw/') + 'HEAD/' + name;
      add(add(list, 'li', ''), 'a', item.name + (item.dir ? '/' : ''), root + suffix);
    });
    if (!data.items.length) add(list, 'li', t('empty'));
    panel.hidden = false;
  }

  document.getElementById('tokenForm').addEventListener('submit', async function (event) {
    event.preventDefault();
    panel.hidden = true;
    apiStatus.dataset.kind = 'error';
    if (location.protocol !== 'https:') {
      tokenInput.value = '';
      apiStatus.textContent = t('secure');
      return;
    }
    var path;
    try {
      var target = new URL(normalize(address.value).slice((ORIGIN + PREFIX).length));
      path = target.pathname.replace(/\\/$/, '');
      if (!/^(www\\.)?github\\.com$/.test(target.hostname) ||
          !/^\\/[\\w.-]+(?:\\/[\\w.-]+)?$/.test(path) || /\\.git$/i.test(path)) throw Error();
    } catch (_) {
      apiStatus.textContent = t('rootOnly');
      address.focus();
      return;
    }
    var button = this.querySelector('button');
    button.disabled = true;
    document.getElementById('result').hidden = true;
    apiStatus.dataset.kind = '';
    apiStatus.textContent = t('loading');
    try {
      var submitted = address.value;
      var pending = fetch(PREFIX + 'overview', {
        method:'POST', mode:'same-origin', credentials:'omit', cache:'no-store', redirect:'error',
        headers:{ Authorization:'Bearer ' + tokenInput.value.trim(), 'X-GitHub-Path':path }
      });
      tokenInput.value = '';
      var response = await pending;
      if (!response.ok) throw response.status;
      var data = await response.json();
      if (submitted !== address.value) return;
      renderOverview(path, data);
      apiStatus.textContent = t('apiDone');
    } catch (status) {
      apiStatus.dataset.kind = 'error';
      apiStatus.textContent = t([401,403,404,429].includes(status) ? 'api' + status : 'apiError');
    } finally {
      tokenInput.value = '';
      button.disabled = false;
    }
  });

  document.getElementById('cloneCmd').textContent =
    'git clone ' + ORIGIN + PREFIX + 'https://github.com/owner/repo.git';

  // Older builds remembered the last generated link and pre-filled the input on
  // every visit; clear the stale key so the box always starts empty.
  try { localStorage.removeItem('gh-proxy-next:last'); } catch (e) {}

  applyLang();

  async function visitorCount() {
    if (!${hasCounter}) {
      // Dashboard-only deployments have no persistent storage. Never send the
      // current URL, which may contain a private download target.
      var stats = await fetch('https://cdn.busuanzi.cc/api.php', {
        method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer',
        body: JSON.stringify({ url: ORIGIN + PREFIX, referrer: '' })
      });
      if (!stats.ok) return;
      return Number((await stats.json()).busuanzi_site_uv);
    }
    var key = 'gh-proxy-next:visitor:' + PREFIX;
    var id = localStorage.getItem(key);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(key, id);
    }
    var res = await fetch(PREFIX + 'visitors', {
      method: 'POST', mode: 'same-origin', credentials: 'omit', headers: { 'X-Visitor-Id': id }
    });
    if (res.status !== 200) return;
    return (await res.json()).count;
  }

  async function showVisitors() {
    var count = await visitorCount();
    if (!Number.isSafeInteger(count) || count < 1) return;
    var value = document.getElementById('visitor-count');
    value.textContent = count.toLocaleString('en-US');
    value.parentElement.hidden = false;
  }
  showVisitors().catch(function () {});

  fetch(PREFIX + 'healthz', { cache: 'no-store' })
    .then(function (res) { return res.ok ? res.json() : Promise.reject(new Error('bad status')); })
    .then(function (data) { setStatus('ok', t('status.ok')); })
    .catch(function () { setStatus('fail', t('status.fail')); });
})();
</script>
</body>
</html>`;
}

/**
 * @param {{ status: number, title: string, message: string, detail?: string, originalUrl?: string, prefix: string, version: string }} options
 * @returns {string}
 */
export function errorPage(options) {
  const { status, title, message, detail = '', originalUrl = '', prefix, version } = options;
  const link = /^https?:\/\//i.test(originalUrl)
    ? `<p class="fine">${escapeHtml('原始链接')}：<a href="${escapeHtml(originalUrl)}" rel="noopener noreferrer">${escapeHtml(
        originalUrl,
      )}</a></p>`
    : '';
  const detailHtml = detail ? `<pre><code>${escapeHtml(detail)}</code></pre>` : '';

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${status} · ${escapeHtml(title)}</title>
<style>${SHARED_CSS}
.error-code{font-family:var(--mono);font-size:12px;letter-spacing:.12em;color:var(--danger);margin:0 0 12px}
.error-card{margin-top:34px;background:var(--card);border:1px solid var(--line);border-radius:14px;padding:22px}
.error-card h2{text-transform:none;letter-spacing:-.01em;font-size:16px;color:var(--ink);margin:0 0 8px}
.error-card p{color:var(--muted);font-size:13.5px;margin:0 0 10px}
.error-card pre{margin-top:12px}
ul.supported{color:var(--muted);font-size:13px;padding-left:18px;margin:12px 0 0}
ul.supported li{margin:4px 0}
</style>
</head>
<body>
<div class="wrap">
  <header class="top">
    <a class="brand" href="${escapeHtml(prefix)}"><span class="mark">${MARK_SVG}</span><span>gh-proxy<span class="dim">/next</span></span></a>
    <span class="status"><i></i>v${escapeHtml(version)}</span>
  </header>
  <main>
    <p class="error-code">HTTP ${status}</p>
    <h1 style="font-size:clamp(28px,5vw,40px)">${escapeHtml(title)}</h1>
    <p class="lede">${escapeHtml(message)}</p>
    <div class="error-card">
      <h2>支持的链接</h2>
      <ul class="supported">
        <li>username.github.io/project/ (GitHub Pages)</li>
        <li>github.com/USER （作者 / 组织主页，支持 ?tab=repositories 等标签页）</li>
        <li>github.com/OWNER/REPO/releases/download/TAG/FILE</li>
        <li>github.com/OWNER/REPO/archive/refs/heads/BRANCH.zip</li>
        <li>github.com/OWNER/REPO/blob/REF/PATH</li>
        <li>raw.githubusercontent.com/OWNER/REPO/REF/PATH</li>
        <li>gist.githubusercontent.com/USER/ID/raw/FILE</li>
        <li>git clone 代理地址 + https://github.com/OWNER/REPO.git</li>
      </ul>
      ${detailHtml}
      ${link}
      <p class="fine"><a href="${escapeHtml(prefix)}">返回首页</a> · <a href="https://github.com/hunshcn/gh-proxy" rel="noopener noreferrer">原项目</a></p>
    </div>
  </main>
</div>
</body>
</html>`;
}

/**
 * @param {Record<string, unknown>} payload
 * @param {number} [status]
 * @returns {Response}
 */
export function jsonResponse(payload, status = 200) {
  return new Response(`${JSON.stringify(payload, null, 2)}\n`, {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
    },
  });
}

/**
 * @param {string} body
 * @param {number} [status]
 * @returns {Response}
 */
export function htmlResponse(body, status = 200) {
  return new Response(body, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
    },
  });
}
