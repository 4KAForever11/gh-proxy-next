import { parseTarget } from './router.js';
import { escapeHtml } from './pages.js';
import { addRepositoryDetails } from './repository-details.js';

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

export async function staticAsset(request, path, fetcher = fetch, config = {}) {
  const denied = readOnly(request);
  if (denied) return denied;
  const url = URL.parse('https://' + path);
  if (!url || !assetUrl(url, config)) return new Response(null, { status: 404 });
  const badge = url.hostname === 'github.com';
  let upstream;
  try {
    upstream = await fetcher(url.href, { redirect: 'manual', method: request.method });
  } catch {
    return new Response(null, { status: 502 });
  }
  const type = upstream.headers.get('content-type') || '';
  const allowed = url.hostname === 'github.githubassets.com'
    ? /^(?:text\/css|image\/[\w.+-]+|font\/woff2?)(?:;|$)/i : /^image\/[\w.+-]+(?:;|$)/i;
  if (!upstream.ok || !allowed.test(type)) {
    return new Response(null, { status: 404 });
  }
  return new Response(upstream.body, { headers: {
    'content-type': type, 'cache-control': badge ? 'public, max-age=60' : 'public, max-age=86400',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    'x-content-type-options': 'nosniff',
  } });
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

  const path = new URL(href).pathname;
  const repo = path.split('/').slice(1, 3).join('/');
  const root = escapeHtml(config.prefix + 'https://github.com/' + repo);
  const rawPath = path.slice(repo.length + 1).replace(/^\/blob\//, '/raw/');
  const raw = rawPath.startsWith('/raw/') ? `<a href="${root}${escapeHtml(rawPath)}">Raw</a>` : '';
  const bar = `<nav style="display:flex;gap:16px;flex-wrap:wrap;padding:12px 16px;align-items:center;border-bottom:1px solid #8885;font:14px system-ui;overflow-wrap:anywhere">
    <a href="${escapeHtml(config.prefix)}">gh-proxy / 只读</a><strong><a href="${root}">${repo}</a></strong>
    <a href="${root}/releases">Releases</a><a href="${root}/issues">Issues</a>
    <a href="${root}/archive/HEAD.zip">ZIP</a>${raw}<a style="margin-left:auto" href="${escapeHtml(href)}">GitHub ↗</a></nav>`;

  function rewrite(element, attr, resource) {
    const link = webLink(element.getAttribute(attr), href, config, resource);
    if (link) element.setAttribute(attr, link);
    else element.removeAttribute(attr);
  }
  const rewriter = new HTMLRewriter();
  if (upstream.ok && (path === '/' + repo || path === '/' + repo + '/' || path.startsWith('/' + repo + '/tree/'))) {
    addRepositoryDetails(rewriter, repo, path, config, fetcher);
  }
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
    .on('img,source', { element(el) {
      el.removeAttribute('srcset');
      rewrite(el, 'src', true);
    } })
    .on('include-fragment[src]', { element(el) {
      const src = el.getAttribute('src');
      if (!src.includes('/releases/expanded_assets/')) return el.remove();
      const link = webLink(src, href, config);
      if (!link) return el.remove();
      el.replace(`<a href="${escapeHtml(link)}">查看下载附件 / Assets</a>`, { html: true });
    } })
    .on('body', { element(el) { el.prepend(bar, { html: true }); } });
  if (path.startsWith('/' + repo + '/releases/expanded_assets/')) {
    rewriter.onDocument({ end(end) { end.append(bar, { html: true }); } });
  }
  return rewriter.transform(response);
}
