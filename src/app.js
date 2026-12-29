// @ts-check
/**
 * Request router.
 *
 * Path layout:
 *   /                       landing page
 *   /healthz                JSON health check (also mounted under PREFIX)
 *   /<github-url>           proxied download / raw file / git endpoint
 *
 * The legacy `?q=<url>` form is still supported and 301s to the path form.
 */

import { readConfig } from './config.js';
import { overview } from './overview.js';
import { recordVisit } from './visitors.js';
import { repositoryPage, staticAsset } from './web.js';
import { pagesSite } from './github-pages.js';
import { extractRawTarget, parseTarget } from './router.js';
import { proxyTarget, ProxyError } from './proxy.js';
import { errorPage, htmlResponse, jsonResponse, landingPage } from './pages.js';

const PREFLIGHT_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, HEAD, POST, OPTIONS',
  'access-control-allow-headers':
    'Accept, Accept-Language, Authorization, Content-Type, Git-Protocol, Range, If-Match, If-Modified-Since, If-None-Match, If-Range, If-Unmodified-Since, User-Agent',
  'access-control-max-age': '86400',
};

/**
 * @returns {Response}
 */
function preflight() {
  return new Response(null, { status: 204, headers: PREFLIGHT_HEADERS });
}

/**
 * @param {string} body
 * @param {number} status
 * @param {boolean} headOnly
 * @returns {Response}
 */
function html(body, status, headOnly) {
  const response = htmlResponse(body, status);
  if (!headOnly) return response;
  return new Response(null, { status: response.status, headers: response.headers });
}

/**
 * @param {import('./config.js').ProxyConfig} config
 * @param {{ status: number, title: string, message: string, detail?: string, originalUrl?: string }} options
 * @param {boolean} headOnly
 * @returns {Response}
 */
function fail(config, options, headOnly) {
  const body = errorPage({ ...options, prefix: config.prefix, version: config.version });
  return html(body, options.status, headOnly);
}

/**
 * @param {import('./router.js').TargetFailure} failure
 * @returns {{ status: number, title: string, message: string }}
 */
function describeFailure(failure) {
  switch (failure.reason) {
    case 'host':
      return {
        status: 400,
        title: '这个域名不受支持',
        message:
          '请输入 GitHub 仓库、文件或 GitHub Pages（用户名.github.io）的链接。',
      };
    case 'webpage':
      return {
        status: 400,
        title: '暂不支持此页面',
        message:
          '请使用公开仓库、作者主页、目录、发布页或文件链接。登录和修改操作请前往 GitHub。',
      };
    case 'push':
      return {
        status: 405,
        title: '不支持 push',
        message: '这个代理是只读的，只支持 clone / fetch / 下载，不支持推送代码。',
      };
    case 'credentials':
      return {
        status: 400,
        title: '不要把凭据写进上游链接',
        message:
          '私有仓库请把 token 放在代理域名之前，例如 https://TOKEN@你的域名/https://github.com/owner/repo.git。',
      };
    case 'shape':
      return {
        status: 400,
        title: '链接不完整',
        message: '这个链接缺少 owner、repo 或文件路径，无法定位到具体文件。',
      };
    case 'invalid':
    default:
      return {
        status: 400,
        title: '链接格式不正确',
        message: '请粘贴完整的 GitHub 链接，例如 https://github.com/owner/repo/releases/download/v1.0/app.zip。',
      };
  }
}

/**
 * @param {Request} request
 * @param {Record<string, unknown>} [env]
 * @param {{ fetch?: typeof fetch, ctx?: unknown }} [deps]
 * @returns {Promise<Response>}
 */
export async function handleRequest(request, env = {}, deps = {}) {
  const config = readConfig(env);
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  const headOnly = method === 'HEAD';
  const path = url.pathname;
  const prefix = config.prefix;

  if (path === `${prefix}visitors`) return recordVisit(request, env.VISITORS);
  if (path === `${prefix}overview`) return overview(request, config, deps.fetch);
  if (method === 'OPTIONS') return preflight();

  // Health check: available at the root and under the mount prefix.
  if (path === '/healthz' || path === `${prefix}healthz`) {
    if (method !== 'GET' && method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405, headers: { allow: 'GET, HEAD, OPTIONS' } });
    }
    const payload = {
      ok: true,
      name: config.name,
      version: config.version,
      commit: config.commit || null,
      prefix: config.prefix,
      time: new Date().toISOString(),
    };
    const response = jsonResponse(payload);
    return headOnly ? new Response(null, { status: 200, headers: response.headers }) : response;
  }

  if (path === '/robots.txt' || path === `${prefix}robots.txt`) {
    return new Response('User-agent: *\nDisallow: /\n', {
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400' },
    });
  }

  if (path === '/favicon.ico' || path === `${prefix}favicon.ico`) {
    return new Response(null, { status: 204 });
  }

  // `/gh` -> `/gh/`
  if (prefix !== '/' && path === prefix.slice(0, -1)) {
    return Response.redirect(new URL(prefix, url.origin).href, 308);
  }

  // Landing page.
  if (path === '/' || path === prefix) {
    if (method !== 'GET' && !headOnly) {
      return new Response('Method Not Allowed', { status: 405, headers: { allow: 'GET, HEAD, OPTIONS' } });
    }

    // Legacy `?q=` form used by the original project and its bookmarks.
    const q = url.searchParams.get('q');
    if (q) {
      const target = q.replace(/^\/+/, '');
      return Response.redirect(new URL(`${prefix}${target}`, url.origin).href, 301);
    }

    if (prefix !== '/' && path === '/') {
      return fail(
        config,
        { status: 404, title: '路径不存在', message: `这个 Worker 挂载在 ${prefix} 下，请访问 ${prefix}。` },
        headOnly,
      );
    }

    const home = html(landingPage(prefix, config.version, Boolean(env.VISITORS)), 200, headOnly);
    home.headers.set('content-security-policy', "frame-ancestors 'none'; base-uri 'none'; form-action 'none'; connect-src 'self' https://cdn.busuanzi.cc");
    return home;
  }

  if (prefix !== '/' && !path.startsWith(prefix)) {
    return fail(
      config,
      { status: 404, title: '路径不存在', message: `这个 Worker 只处理 ${prefix} 下的请求。` },
      headOnly,
    );
  }

  // Proxy requests.
  if (method !== 'GET' && !headOnly && method !== 'POST') {
    return new Response('Method Not Allowed', {
      status: 405,
      headers: { allow: 'GET, HEAD, POST, OPTIONS', 'content-type': 'text/plain; charset=utf-8' },
    });
  }

  const rawTarget = extractRawTarget(url, prefix);
  if (!rawTarget) {
    return fail(config, { status: 404, title: '路径不存在', message: '没有找到要代理的 GitHub 链接。' }, headOnly);
  }

  if (rawTarget.startsWith('_static/')) {
    return staticAsset(request, rawTarget.slice(8), deps.fetch, config);
  }
  const parsed = parseTarget(rawTarget, { whitelist: config.whitelist });
  if (!parsed.ok) {
    const described = describeFailure(parsed);
    if (parsed.reason === 'host' && config.whitelist.length) {
      described.status = 403;
      described.title = '这个仓库不在白名单里';
      described.message = '当前部署只代理白名单内的仓库。';
    }
    return fail(config, { ...described, originalUrl: parsed.href }, headOnly);
  }

  try {
    if (parsed.target.mode === 'pages') {
      return await pagesSite(request, parsed.target.href, config, deps.fetch);
    }
    if (parsed.target.mode === 'page' || parsed.target.mode === 'profile') {
      return await repositoryPage(request, parsed.target.href, config, deps.fetch);
    }
    return await proxyTarget(request, parsed.target, config, deps);
  } catch (error) {
    if (error instanceof ProxyError) {
      const messages = {
        'blocked-redirect': {
          title: '上游跳转被拒绝',
          message: 'GitHub 把请求重定向到了不受信任的域名，已中止以防开放代理。',
        },
        'too-many-redirects': {
          title: '上游跳转次数过多',
          message: 'GitHub 的跳转链异常，请稍后重试或直接访问原链接。',
        },
        upstream: {
          title: '无法连接 GitHub',
          message: '代理请求上游时失败。请确认链接有效；如果持续失败，可能是当前网络无法访问 GitHub。',
        },
      };
      const info = messages[error.code] ?? messages.upstream;
      console.error('gh-proxy-next upstream error', error.code, error.message);
      return fail(config, { status: error.status, ...info, detail: error.message, originalUrl: parsed.target.original }, headOnly);
    }

    console.error('gh-proxy-next unexpected error', error);
    return fail(
      config,
      {
        status: 502,
        title: '代理内部错误',
        message: '处理请求时发生了未预期的错误，请稍后重试。',
        detail: error instanceof Error ? error.message : String(error),
        originalUrl: parsed.target.original,
      },
      headOnly,
    );
  }
}
