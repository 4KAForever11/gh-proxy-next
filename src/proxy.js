// @ts-check
/**
 * Outbound request handling.
 *
 * Responsibilities:
 *  - forward only the headers an upstream actually needs (never cookies,
 *    never the proxy's own Host / Cloudflare headers);
 *  - follow GitHub's redirect chain to the asset CDNs, but only to hosts on
 *    the allowlist;
 *  - stream the body back untouched so large releases and `git clone` work;
 *  - expose the response to browsers via CORS.
 */

import { isAllowedHost } from './router.js';

const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);

/** Headers that must never be copied from the inbound request. */
const REQUEST_HEADER_ALLOWLIST = new Set([
  'accept',
  'accept-language',
  'content-type',
  'git-protocol',
  'if-match',
  'if-modified-since',
  'if-none-match',
  'if-range',
  'if-unmodified-since',
  'range',
  'user-agent',
]);

/** Headers that describe a single hop and must not be forwarded. */
const HOP_BY_HOP = [
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
];

/** Upstream headers that are meaningless (or dangerous) on the proxy origin. */
const STRIPPED_RESPONSE_HEADERS = [
  ...HOP_BY_HOP,
  'clear-site-data',
  'content-security-policy',
  'content-security-policy-report-only',
  'public-key-pins',
  'set-cookie',
  'set-cookie2',
  'strict-transport-security',
];

export class ProxyError extends Error {
  /**
   * @param {'blocked-redirect'|'too-many-redirects'|'upstream'} code
   * @param {string} message
   * @param {number} [status]
   */
  constructor(code, message, status = 502) {
    super(message);
    this.name = 'ProxyError';
    this.code = code;
    this.status = status;
  }
}

/**
 * @param {Request} request
 * @param {import('./router.js').Target} target
 * @returns {Headers}
 */
export function buildUpstreamHeaders(request, target) {
  const source = request.headers;
  /** @type {Headers} */
  const headers = new Headers();

  for (const name of REQUEST_HEADER_ALLOWLIST) {
    const value = source.get(name);
    if (value !== null) headers.set(name, value);
  }

  // Private repositories: `git clone https://TOKEN@proxy/https://github.com/...`
  // arrives as Basic auth for the proxy host. Forward it only for git traffic;
  // ordinary downloads never need (and should never leak) credentials.
  if (target.mode === 'git') {
    const authorization = source.get('authorization');
    if (authorization !== null) headers.set('authorization', authorization);
  }

  // Let the Cloudflare edge negotiate compression instead of forwarding the
  // client's encoding preferences to GitHub verbatim.
  headers.delete('accept-encoding');

  return headers;
}

/**
 * @param {Response} upstream
 * @param {string} requestOrigin
 * @param {string} prefix
 * @returns {Headers}
 */
export function buildResponseHeaders(upstream, requestOrigin, prefix) {
  const headers = new Headers(upstream.headers);
  for (const name of STRIPPED_RESPONSE_HEADERS) headers.delete(name);

  headers.set('access-control-allow-origin', '*');
  headers.set('access-control-expose-headers', '*');
  headers.set('x-gh-proxy', 'next');

  // If we have to hand a redirect back to the client (e.g. a 307 for a POST
  // body we cannot replay), keep it inside the proxy.
  const location = headers.get('location');
  if (location) {
    headers.set('location', rewriteLocation(location, requestOrigin, prefix));
  }

  return headers;
}

/**
 * @param {string} location
 * @param {string} requestOrigin
 * @param {string} prefix
 * @returns {string}
 */
export function rewriteLocation(location, requestOrigin, prefix) {
  try {
    const url = new URL(location, requestOrigin);
    if (!isAllowedHost(url.hostname)) return location;
    return `${requestOrigin}${prefix}${url.href}`;
  } catch {
    return location;
  }
}

/**
 * @param {number} status
 * @returns {boolean}
 */
function isRedirect(status) {
  return REDIRECT_STATUS.has(status);
}

/**
 * @param {number} status
 * @returns {boolean}
 */
function isNullBodyStatus(status) {
  return status === 204 || status === 205 || status === 304;
}

/**
 * @param {typeof fetch} fetchImpl
 * @param {string} url
 * @param {RequestInit} init
 * @param {number} retries
 * @returns {Promise<Response>}
 */
async function fetchWithRetry(fetchImpl, url, init, retries) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await fetchImpl(url, init);
    } catch (error) {
      lastError = error;
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, 120 * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

/**
 * Proxy one request to one already-validated upstream target.
 *
 * @param {Request} request
 * @param {import('./router.js').Target} target
 * @param {import('./config.js').ProxyConfig} config
 * @param {{ fetch?: typeof fetch }} [deps]
 * @returns {Promise<Response>}
 */
export async function proxyTarget(request, target, config, deps = {}) {
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  const requestOrigin = new URL(request.url).origin;
  const method = request.method.toUpperCase();

  if (!['GET', 'HEAD', 'POST'].includes(method)) {
    return new Response('Method Not Allowed', {
      status: 405,
      headers: { allow: 'GET, HEAD, POST, OPTIONS', 'content-type': 'text/plain; charset=utf-8' },
    });
  }

  const headers = buildUpstreamHeaders(request, target);
  let body = method === 'GET' || method === 'HEAD' ? undefined : request.body;
  let currentUrl = new URL(target.href);
  let currentMethod = method;

  const signal =
    config.timeoutMs > 0 && typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
      ? AbortSignal.timeout(config.timeoutMs)
      : undefined;

  /** @type {Response | undefined} */
  let upstream;

  // Cloudflare's outbound connections occasionally drop mid-handshake
  // ("Network connection lost."). A bodiless request is safe to replay, so give
  // it one more chance before reporting a gateway error. Streamed POST bodies
  // are never retried — replaying them could corrupt the pack data.
  const retries = body === undefined ? 1 : 0;

  for (let hop = 0; hop <= config.maxRedirects; hop += 1) {
    try {
      upstream = await fetchWithRetry(fetchImpl, currentUrl.href, {
        method: currentMethod,
        headers,
        body,
        redirect: 'manual',
        signal,
      }, retries);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new ProxyError('upstream', message);
    }

    if (!isRedirect(upstream.status)) break;

    const location = upstream.headers.get('location');
    if (!location) break;

    let nextUrl;
    try {
      nextUrl = new URL(location, currentUrl);
    } catch {
      throw new ProxyError('blocked-redirect', `Invalid upstream redirect: ${location}`);
    }

    if (!isAllowedHost(nextUrl.hostname)) {
      throw new ProxyError(
        'blocked-redirect',
        `Upstream redirected to a host outside the allowlist: ${nextUrl.hostname}`,
      );
    }

    // A redirect for a streamed body cannot be replayed. Hand the 3xx back to
    // the caller with a proxied Location instead of silently dropping the body.
    if (body !== undefined && (upstream.status === 307 || upstream.status === 308)) {
      break;
    }

    if (upstream.status === 303 || ((upstream.status === 301 || upstream.status === 302) && currentMethod === 'POST')) {
      currentMethod = 'GET';
      body = undefined;
      headers.delete('content-type');
    }

    // HEAD stays HEAD; GET stays GET.
    currentUrl = nextUrl;

    // The intermediate body is never read; release the connection.
    if (upstream.body) {
      try {
        await upstream.body.cancel();
      } catch {
        /* already closed */
      }
    }

    if (hop === config.maxRedirects) {
      throw new ProxyError('too-many-redirects', `More than ${config.maxRedirects} redirects`);
    }
  }

  if (!upstream) {
    throw new ProxyError('upstream', 'No upstream response');
  }

  const responseHeaders = buildResponseHeaders(upstream, requestOrigin, config.prefix);
  const nullBody =
    currentMethod === 'HEAD' || isNullBodyStatus(upstream.status) || upstream.body === null;

  return new Response(nullBody ? null : upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}
