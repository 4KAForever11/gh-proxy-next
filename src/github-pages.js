import { parseTarget } from './router.js';

// Sandboxed documents cannot use the proxy origin's storage. Some documentation
// sites read preferences before rendering, so give them a per-document store.
const preferences = `<script>(() => {
  for (const key of ['localStorage', 'sessionStorage']) {
    const values = new Map();
    Object.defineProperty(window, key, { value: {
      get length() { return values.size; },
      key(i) { return Array.from(values.keys())[i] ?? null; },
      getItem(k) { return values.get(String(k)) ?? null; },
      setItem(k, v) { values.set(String(k), String(v)); },
      removeItem(k) { values.delete(String(k)); },
      clear() { values.clear(); }
    }});
  }
})();</script>`;

export function pagesLink(value, base, config, navigation = false) {
  if (!value || value.startsWith('#')) return value;
  const url = URL.parse(value.replaceAll('&amp;', '&'), base);
  if (!url || !['https:', 'http:'].includes(url.protocol)) return value;
  const parsed = parseTarget(url.href, config);
  if (parsed.ok && (parsed.target.mode === 'pages' ||
      (navigation && parsed.target.host === 'github.com' && parsed.target.mode !== 'git'))) {
    return config.prefix + parsed.target.href + url.hash;
  }
  return value;
}

export function pagesCss(css, base, config) {
  // Relative paths already resolve against the proxied stylesheet URL.
  return css.replace(/(url\(\s*|@import\s+)(["']?)((?:https?:)?\/[^\s"'()]*)\2/gi,
    (match, start, quote, path) => start + quote + pagesLink(path, base, config) + quote);
}

function rewritePage(response, href, config) {
  let base = href;
  let style = '';
  const rewrite = value => pagesLink(value, base, config);
  return new HTMLRewriter()
    .on('head', { element(el) { el.prepend(preferences, { html: true }); } })
    .on('base[href]', { element(el) {
      const url = URL.parse(el.getAttribute('href'), base);
      if (url && url.origin === new URL(href).origin) {
        base = url.href;
        el.setAttribute('href', rewrite(base));
      } else el.remove();
    } })
    .on('meta[http-equiv]', { element(el) {
      if (/^(refresh|content-security-policy)$/i.test(el.getAttribute('http-equiv'))) el.remove();
    } })
    .on('[href]:not(base),[src],[poster]', { element(el) {
      const nav = el.tagName === 'a' || el.tagName === 'area';
      if (nav) el.setAttribute('rel', 'noopener noreferrer');
      for (const attr of ['href', 'src', 'poster']) {
        const value = el.getAttribute(attr);
        if (value) el.setAttribute(attr, pagesLink(value, base, config, nav));
      }
    } })
    .on('[srcset]', { element(el) {
      const value = el.getAttribute('srcset');
      if (!value.includes('data:')) el.setAttribute('srcset', value.replace(/(^|,\s*)([^\s,]+)/g,
        (_, separator, path) => separator + rewrite(path)));
    } })
    .on('[style]', { element(el) {
      el.setAttribute('style', pagesCss(el.getAttribute('style'), base, config));
    } })
    .on('style', { text(chunk) {
      style += chunk.text;
      if (!chunk.lastInTextNode) return chunk.remove();
      chunk.replace(pagesCss(style, base, config), { html: true });
      style = '';
    } })
    .transform(response);
}

export async function pagesSite(request, href, config, fetcher = fetch) {
  const { method } = request;
  if (!['GET', 'HEAD'].includes(method)) return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
  if (request.headers.has('service-worker')) return new Response(null, { status: 403 });
  const incoming = new URL(request.url);
  if (new URL(href).pathname === '/' && !incoming.pathname.endsWith('/')) {
    return new Response(null, { status: 302, headers: { location: config.prefix + href } });
  }

  const headers = new Headers({ 'user-agent': 'gh-proxy-next' });
  if (request.headers.has('range')) headers.set('range', request.headers.get('range'));
  const upstream = await fetcher(href, { method, headers, redirect: 'manual' });
  if (upstream.status >= 300 && upstream.status < 400) {
    const location = upstream.headers.get('location');
    const url = location && URL.parse(location, href);
    const parsed = url && parseTarget(url.href, config);
    if (!parsed?.ok || parsed.target.mode !== 'pages' || parsed.target.host !== new URL(href).hostname) {
      return new Response('Unsupported GitHub Pages redirect', { status: 502 });
    }
    return new Response(null, { status: 302, headers: { location: config.prefix + parsed.target.href + url.hash } });
  }

  // Every response (including SVG and error documents) has an opaque origin.
  // Never inherit upstream cookies, service worker scope or redirect headers.
  const type = upstream.headers.get('content-type') || 'application/octet-stream';
  const output = new Headers({
    'content-type': type,
    'cache-control': upstream.status === 200 ? 'public, max-age=300' : 'no-store',
    'access-control-allow-origin': '*',
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
    'content-security-policy': `sandbox allow-scripts allow-popups allow-downloads; base-uri ${incoming.origin}; form-action 'none'; frame-ancestors 'none'; frame-src 'none'; object-src 'none'; worker-src 'none'; connect-src ${incoming.origin}; script-src 'unsafe-inline' ${incoming.origin} https:`,
  });
  for (const key of ['content-range', 'accept-ranges', 'content-disposition']) {
    if (upstream.headers.has(key)) output.set(key, upstream.headers.get(key));
  }
  const response = new Response(upstream.body, { status: upstream.status, headers: output });
  if (method === 'HEAD' || upstream.status === 206) return response;
  if (/^text\/html\b/i.test(type)) return rewritePage(response, href, config);
  if (/^text\/css\b/i.test(type)) return new Response(pagesCss(await response.text(), href, config), {
    status: response.status, headers: output,
  });
  return response;
}
