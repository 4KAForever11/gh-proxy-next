import { parseTarget, profilePath } from './router.js';
import { escapeHtml } from './pages.js';
import { addRepositoryDetails } from './repository-details.js';
import { addReadOnlyControls } from './repository-controls.js';

const assetHosts = new Set([
  'github.githubassets.com', 'avatars.githubusercontent.com',
  'camo.githubusercontent.com', 'opengraph.githubassets.com',
  'user-images.githubusercontent.com', 'media.githubusercontent.com',
]);

const badgePath = /^\/([\w.-]+)\/([\w.-]+)\/(?:actions\/workflows\/[\w.-]+|workflows\/[^/]+)\/badge\.svg$/;

function readOnly(request) {
  if (request.method === 'GET' || request.method === 'HEAD') return null;
  return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
}

function assetUrl(url, config) {
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return false;
  if (url.hostname === 'github.com') {
    const match = badgePath.exec(url.pathname);
    return match && parseTarget(`https://github.com/${match[1]}/${match[2]}`, config).ok;
  }
  if (url.hostname === 'media.githubusercontent.com') {
    return url.pathname.startsWith('/media/') &&
      parseTarget('https://raw.githubusercontent.com/' + url.pathname.slice(7), config).ok;
  }
  return assetHosts.has(url.hostname) &&
    (url.hostname !== 'github.githubassets.com' || url.pathname.startsWith('/assets/'));
}

function badgeOptions(timeout) {
  return {
    headers: { accept: 'image/svg+xml', 'user-agent': 'gh-proxy-next' },
    signal: AbortSignal.timeout(timeout), cf: { cacheEverything: true, cacheTtlByStatus: { 200: 60, '400-599': 0 } },
  };
}

export async function staticAsset(request, path, fetcher = fetch, config = {}) {
  const denied = readOnly(request);
  if (denied) return denied;
  const url = URL.parse('https://' + path);
  if (!url || !assetUrl(url, config)) return new Response(null, { status: 404 });
  const badge = url.hostname === 'github.com';
  let upstream;
  try {
    upstream = await fetcher(url.href, {
      redirect: 'manual', method: request.method,
      ...(badge ? badgeOptions(4000) : {}),
    });
  } catch {
    return new Response(null, { status: 502 });
  }
  const type = upstream.headers.get('content-type') || '';
  const allowed = url.hostname === 'github.githubassets.com'
    ? /^(?:text\/css|image\/[\w.+-]+|font\/woff2?)(?:;|$)/i : /^image\/[\w.+-]+(?:;|$)/i;
  if (!upstream.ok || !allowed.test(type)) {
    return new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } });
  }
  return new Response(upstream.body, { headers: {
    'content-type': type, 'cache-control': badge ? 'public, max-age=60' : 'public, max-age=86400',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    'x-content-type-options': 'nosniff',
  } });
}

// Inline small, verified workflow badges so browsers need no second request.
// Retain the same-origin URL if GitHub times out, rate-limits or returns a non-SVG.
export async function badgeSource(url, fetcher, fallback) {
  try {
    const response = await fetcher(url, { redirect: 'manual', ...badgeOptions(1500) });
    if (response.status !== 200 || !/^image\/svg\+xml(?:;|$)/i.test(response.headers.get('content-type')) ||
        Number(response.headers.get('content-length')) > 16384) return fallback;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > 16384) return fallback;
    const svg = new TextDecoder().decode(bytes).trim();
    if (!/^<svg\b/.test(svg) || !svg.endsWith('</svg>')) return fallback;
    return 'data:image/svg+xml;base64,' + btoa(String.fromCharCode(...bytes));
  } catch {
    return fallback;
  }
}

export function webLink(value, base, config, resource = false) {
  if (!value || value.startsWith('#')) return value;
  const url = URL.parse(value.replaceAll('&amp;', '&'), base);
  if (!url || url.username || url.password || url.port || !['http:', 'https:'].includes(url.protocol)) return null;
  if (assetUrl(url, config)) return config.prefix + '_static/' + url.host + url.pathname + url.search;
  if (url.hostname === 'github.com' && /^\/[^/]+\/[^/]+\/blob\//.test(url.pathname) && !resource) {
    url.searchParams.set('gh-view', '1');
  }
  const parsed = parseTarget(url.href, config);
  if (parsed.ok && parsed.target.mode !== 'git') return config.prefix + url.href;
  return resource ? null : url.href;
}

export async function repositoryPage(request, href, config, fetcher = fetch) {
  const denied = readOnly(request);
  if (denied) return denied;
  const upstream = await fetcher(href, {
    method: request.method, redirect: 'manual',
    headers: { accept: 'text/html', 'user-agent': 'gh-proxy-next' },
  });
  const location = upstream.headers.get('location');
  const path = new URL(href).pathname;
  const overviewPath = path.replace(/\/$/, '').split('/').slice(0, 3).join('/');
  const settings = escapeHtml(config.prefix + '#overview=' + encodeURIComponent(overviewPath));
  if ([403, 429].includes(upstream.status) && request.method === 'GET') {
    return new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
      <title>GitHub · ${upstream.status}</title>
      <main style="font:16px/1.7 system-ui;max-width:38em;margin:12vh auto;padding:16px">
      <h1>GitHub 暂时限制了访问</h1><p>HTTP ${upstream.status} · 可能是访问频率或权限限制。请稍后重试，文件下载仍可单独使用。</p>
      <a href="${settings}">使用个人令牌查看公开主页概览 / Open API overview</a></main>`, {
      status: upstream.status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store',
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" },
    });
  }
  if (location && upstream.status >= 300 && upstream.status < 400) {
    const next = webLink(location, href, config);
    if (!next?.startsWith(config.prefix + 'https://github.com/')) {
      return new Response('Unsupported GitHub redirect', { status: 502 });
    }
    return new Response(null, { status: 302, headers: { location: next } });
  }
  if (!/^text\/html\b/i.test(upstream.headers.get('content-type') || '')) {
    return new Response(null, { status: upstream.ok ? 502 : upstream.status });
  }
  const headers = {
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy': "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox allow-same-origin allow-downloads",
    'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff',
    'cache-control': 'public, max-age=30', 'x-robots-tag': 'noindex, nofollow',
  };
  const response = new Response(upstream.body, { status: upstream.status, headers });
  if (request.method === 'HEAD') return response;

  const profile = profilePath(path);
  const repo = profile ? '' : path.split('/').slice(1, 3).join('/');
  const root = escapeHtml(config.prefix + 'https://github.com/' + (profile || repo));
  const rawPath = profile ? '' : path.slice(repo.length + 1).replace(/^\/blob\//, '/raw/');
  const raw = rawPath.startsWith('/raw/') ? `<a href="${root}${escapeHtml(rawPath)}">Raw</a>` : '';
  const navStyle = 'display:flex;gap:16px;flex-wrap:wrap;padding:12px 16px;align-items:center;border-bottom:1px solid #8885;font:14px system-ui;overflow-wrap:anywhere';
  const bar = profile
    ? `<nav style="${navStyle}">
    <a href="${escapeHtml(config.prefix)}">gh-proxy / 只读</a><strong><a href="${root}">${escapeHtml(profile)}</a></strong>
    <a href="${root}?tab=repositories">Repositories</a><a href="${root}?tab=stars">Stars</a>
    <a href="${root}?tab=followers">Followers</a><a href="${root}?tab=following">Following</a>
    <a href="${settings}">令牌概览</a><a style="margin-left:auto" href="${escapeHtml(href)}">GitHub ↗</a></nav>`
    : `<nav style="${navStyle}">
    <a href="${escapeHtml(config.prefix)}">gh-proxy / 只读</a><strong><a href="${root}">${repo}</a></strong>
    <a href="${root}/releases">Releases</a><a href="${root}/issues">Issues</a>
    <a href="${root}/archive/HEAD.zip">ZIP</a>${raw}<a href="${settings}">令牌概览</a><a style="margin-left:auto" href="${escapeHtml(href)}">GitHub ↗</a></nav>`;

  function rewrite(element, attr, resource) {
    const link = webLink(element.getAttribute(attr), href, config, resource);
    if (link) element.setAttribute(attr, link);
    else element.removeAttribute(attr);
  }
  const rewriter = new HTMLRewriter();
  let badgeBudget = 4;
  rewriter
    .on('script,base,iframe,object,embed,meta[http-equiv],header[role="banner"],header.GlobalNav,dialog,input,textarea', { element(el) { el.remove(); } })
    .on('form', { element(el) { el.removeAndKeepContent(); } })
    .on('link', { element(el) {
      if (el.getAttribute('rel') !== 'stylesheet') return el.remove();
      rewrite(el, 'href', true);
    } })
    .on('a[href]', { element(el) {
      el.removeAttribute('ping');
      el.removeAttribute('target');
      rewrite(el, 'href', false);
    } })
    .on('img,source', { async element(el) {
      const src = el.getAttribute('src') || el.getAttribute('data-src');
      const srcset = el.getAttribute('srcset');
      el.removeAttribute('srcset');
      if (!src && srcset) {
        const first = srcset.trim().split(/[\s,]/)[0];
        const link = webLink(first, href, config, true);
        if (link) el.setAttribute(el.tagName === 'source' ? 'srcset' : 'src', link);
        return;
      }
      const link = webLink(src, href, config, true);
      if (!link) return el.removeAttribute('src');
      const badgePrefix = config.prefix + '_static/github.com/';
      if (badgeBudget > 0 && link.startsWith(badgePrefix)) {
        badgeBudget--;
        el.setAttribute('src', await badgeSource('https://github.com/' + link.slice(badgePrefix.length), fetcher, link));
      } else {
        el.setAttribute('src', link);
      }
    } })
    .on('include-fragment[src]', { element(el) {
      const src = el.getAttribute('src');
      if (!src.includes('/releases/expanded_assets/')) return el.remove();
      const link = webLink(src, href, config);
      if (!link) return el.remove();
      el.replace(`<a href="${escapeHtml(link)}">查看下载附件 / Assets</a>`, { html: true });
    } })
    .on('body', { element(el) { el.prepend(bar, { html: true }); } });
  if (!profile && upstream.ok && (path === '/' + repo || path === '/' + repo + '/' || /^\/(tree|blob)\//.test(path.slice(repo.length + 1)))) {
    addRepositoryDetails(rewriter, repo, path, config, fetcher);
    addReadOnlyControls(rewriter, root, rawPath, new URL(request.url).origin);
  }
  if (!profile && path.startsWith('/' + repo + '/releases/expanded_assets/')) {
    rewriter.onDocument({ end(end) { end.append(bar, { html: true }); } });
  }
  return rewriter.transform(response);
}
