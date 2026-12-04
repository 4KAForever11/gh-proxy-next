// @ts-check
/**
 * Runtime configuration, read from Worker environment variables.
 *
 * All values are optional; the defaults reproduce the classic
 * "drop-in" gh-proxy behaviour (serve from the root path).
 */

const DEFAULT_PREFIX = '/';
const DEFAULT_TIMEOUT_MS = 0; // 0 = let the platform decide (streaming friendly)

/**
 * Normalise the mount prefix.
 *
 * The Worker may be mounted at `/` or behind a route such as `example.com/gh/*`.
 * In the latter case the prefix must be `/gh/` - both slashes matter.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function normalizePrefix(value) {
  let prefix = typeof value === 'string' ? value.trim() : '';
  if (!prefix) return DEFAULT_PREFIX;
  if (!prefix.startsWith('/')) prefix = `/${prefix}`;
  if (!prefix.endsWith('/')) prefix = `${prefix}/`;
  return prefix.replace(/\/{2,}/g, '/');
}

/**
 * @param {unknown} value
 * @param {boolean} fallback
 * @returns {boolean}
 */
function toBoolean(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  return /^(1|true|yes|on)$/i.test(String(value).trim());
}

/**
 * @param {unknown} value
 * @returns {string[]}
 */
function toList(value) {
  if (typeof value !== 'string') return [];
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

/**
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
function toPositiveInt(value, fallback) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

/**
 * @typedef {Object} ProxyConfig
 * @property {string} name
 * @property {string} version
 * @property {string} commit
 * @property {string} prefix
 * @property {string[]} whitelist  Substrings a target URL must contain (empty = all).
 * @property {number} timeoutMs      Abort upstream after N ms (0 = disabled).
 * @property {number} maxRedirects
 */

/**
 * @param {Record<string, unknown>} [env]
 * @returns {ProxyConfig}
 */
export function readConfig(env = {}) {
  return {
    name: 'gh-proxy-next',
    version: typeof env.VERSION === 'string' && env.VERSION ? env.VERSION : 'dev',
    commit: typeof env.COMMIT === 'string' ? env.COMMIT : '',
    prefix: normalizePrefix(env.PREFIX),
    whitelist: toList(env.WHITELIST),
    timeoutMs: toPositiveInt(env.UPSTREAM_TIMEOUT_MS, DEFAULT_TIMEOUT_MS),
    maxRedirects: Math.min(Math.max(toPositiveInt(env.MAX_REDIRECTS, 8), 1), 20),
  };
}

/**
 * True when the target passes the optional repository whitelist.
 * An empty whitelist allows every supported GitHub URL.
 *
 * @param {string} href
 * @param {string[]} whitelist
 * @returns {boolean}
 */
export function isWhitelisted(href, whitelist) {
  if (!whitelist.length) return true;
  return whitelist.some((entry) => href.includes(entry));
}
