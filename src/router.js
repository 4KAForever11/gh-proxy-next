// @ts-check
/**
 * Target parsing: turn the path of an incoming proxy request into a concrete
 * GitHub URL, or into a structured reason why it cannot be proxied.
 *
 * Only GitHub-owned hosts are accepted. Everything else is rejected before a
 * single outbound request is made, so this Worker can never become an open
 * proxy or an SSRF pivot.
 */

/**
 * Hosts that may appear as the *upstream* of a proxied request.
 * Includes the asset CDNs GitHub redirects release downloads to.
 */
export const ALLOWED_HOSTS = Object.freeze([
  'github.com',
  'codeload.github.com',
  'raw.githubusercontent.com',
  'gist.githubusercontent.com',
  'gist.github.com',
  'release-assets.githubusercontent.com',
  'objects.githubusercontent.com',
  'github-releases.githubusercontent.com',
]);

const ALLOWED_HOST_SET = new Set(ALLOWED_HOSTS);

/** Read-only git smart-HTTP endpoints. Pushing is intentionally unsupported. */
const GIT_READ_ENDPOINTS = new Set(['info/refs', 'git-upload-pack']);
const GIT_WRITE_ENDPOINTS = new Set(['git-receive-pack']);

const RELEASE_PATH = /^\/[^/]+\/[^/]+\/releases\/(?:download|latest\/download)\/.+/;
const ARCHIVE_PATH = /^\/[^/]+\/[^/]+\/archive\/.+/;
const BLOB_PATH = /^\/[^/]+\/[^/]+\/blob\/(.+)$/;
const RAW_PAGE_PATH = /^\/[^/]+\/[^/]+\/raw\/(.+)$/;
const GIT_PATH = /^\/[^/]+\/[^/]+?\/(info\/refs|git-upload-pack|git-receive-pack)$/;
const CODELOAD_PATH = /^\/[^/]+\/[^/]+\/(?:zip|tar\.gz)\/.+/;
const GIST_RAW_PATH = /^\/[^/]+\/[^/]+\/raw(?:\/.*)?$/;

// Match the part after owner/repo. Account and mutation routes stay on GitHub.
const PAGE_ROUTES = [
  /^(?:|tags|branches|pulls|issues(?:\/\d+)?|pull\/\d+)$/,
  /^(?:tree|blob)\/.+$/,
  /^releases(?:\/latest|\/(?:tag|expanded_assets)\/.+)?$/,
  /^(?:commits|wiki)(?:\/.+)?$|^commit\/[a-f0-9]+$/,
];

function repositoryPath(path) {
  const [, owner, repo, ...rest] = path.split('/');
  if (!owner || !repo || repo.endsWith('.git')) return false;
  if (/^(?:login|logout|settings|account|sessions|signup|orgs|marketplace|users|features|security|apps|topics|site)$/i.test(owner)) return false;
  const route = rest.join('/').replace(/\/$/, '');
  return PAGE_ROUTES.some(pattern => pattern.test(route));
}

const OWNER_REPO_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

// Single-segment github.com paths that belong to GitHub itself, not to a user
// or organisation profile. Keep "github" out: github.com/github is a profile.
const RESERVED_PROFILE_PATHS = new Set([
  'about', 'account', 'admin', 'api', 'apps', 'authentication', 'blog', 'business',
  'careers', 'changelog', 'chat', 'codespaces', 'collections', 'community', 'compare',
  'contact', 'copilot', 'customer-stories', 'dashboard', 'dashboard-feed', 'developer',
  'developers', 'docs', 'download', 'downloads', 'education', 'enterprise', 'events',
  'explore', 'features', 'feedback', 'gist', 'gists', 'home', 'hovercards',
  'integrations', 'issues', 'join', 'login', 'logout', 'marketplace', 'mobile', 'new',
  'notifications', 'oauth', 'open-source', 'organizations', 'orgs', 'packages', 'pages',
  'partners', 'password_reset', 'pricing', 'privacy', 'products', 'profile', 'pulls',
  'readme', 'releases', 'resources', 'search', 'security', 'sessions', 'settings',
  'signin', 'signout', 'signup', 'site', 'solutions', 'sponsors', 'stars', 'status',
  'support', 'team', 'teams', 'terms', 'topics', 'training', 'trending', 'trust-center',
  'users', 'watching', 'webhooks', 'welcome', 'why-github', 'workspace',
]);

// GitHub login names: letters, digits and hyphens, at most 39 characters.
const PROFILE_NAME_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;

/**
 * Recognise a GitHub user / organisation profile root (`/<login>`).
 * Only the bare profile path is accepted here; tabs such as
 * `?tab=repositories` travel in the query string and are kept by parseTarget.
 *
 * @param {string} path
 * @returns {string | null} The login, or null when the path is not a profile.
 */
export function profilePath(path) {
  const segments = path.split('/').filter(Boolean);
  if (segments.length !== 1) return null;
  const login = segments[0];
  if (!PROFILE_NAME_RE.test(login)) return null;
  if (RESERVED_PROFILE_PATHS.has(login.toLowerCase())) return null;
  return login;
}

/**
 * @typedef {'asset'|'archive'|'codeload'|'raw'|'gist'|'git'|'signed'|'page'|'profile'|'pages'} TargetMode
 *
 * @typedef {Object} Target
 * @property {string} href         Absolute upstream URL.
 * @property {string} host         Upstream hostname.
 * @property {TargetMode} mode
 * @property {string} original     URL as the user wrote it.
 */

/**
 * @typedef {Object} TargetFailure
 * @property {false} ok
 * @property {'invalid'|'host'|'webpage'|'push'|'credentials'|'shape'} reason
 * @property {string} [href]       Best-effort original URL, for the UI.
 * @property {string} [host]
 */

/**
 * @param {string} hostname
 * @returns {string}
 */
function canonicalHost(hostname) {
  return hostname.toLowerCase().replace(/^www\./, '');
}

/**
 * @param {string} hostname
 * @returns {boolean}
 */
export function isAllowedHost(hostname) {
  return ALLOWED_HOST_SET.has(canonicalHost(hostname));
}

/**
 * @param {string} value
 * @returns {boolean}
 */
function isOwnerOrRepo(value) {
  return value !== '.' && value !== '..' && OWNER_REPO_RE.test(value);
}

/**
 * Parse whatever follows the mount prefix into an upstream URL.
 *
 * Accepts:
 *   - `https://github.com/...`
 *   - `github.com/...` (scheme added automatically)
 *   - `https:/github.com/...` (Cloudflare collapses `//` in pathnames)
 *
 * @param {string} rawPath  Path + query, already stripped of the mount prefix.
 * @param {{ whitelist?: string[] }} [options]
 * @returns {{ ok: true, target: Target } | TargetFailure}
 */
export function parseTarget(rawPath, options = {}) {
  let raw = String(rawPath || '').trim();
  if (!raw) return { ok: false, reason: 'invalid' };

  // Cloudflare normalises `//` inside a pathname to `/`; restore the scheme.
  raw = raw.replace(/^(https?):\/+/i, '$1://');
  if (raw.startsWith('//')) raw = `https:${raw}`;
  if (!/^https?:\/\//i.test(raw)) raw = `https://${raw.replace(/^\/+/, '')}`;

  /** @type {URL} */
  let url;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: 'invalid' };
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, reason: 'invalid', href: url.href };
  }
  url.protocol = 'https:';
  url.hash = '';

  if (url.username || url.password) {
    // Credentials belong in front of the proxy host (git converts them into an
    // Authorization header). Forwarding credentials embedded in the upstream
    // URL would leak them into redirects and logs.
    return { ok: false, reason: 'credentials', href: url.href };
  }

  // Keep user-controlled Pages content out of the Git/download redirect allowlist.
  const pages = /^([a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?)\.github\.io$/.exec(url.hostname);
  if (pages) {
    const host = url.hostname;
    if (url.port) return { ok: false, reason: 'host', host };
    const owner = '/' + pages[1] + '/';
    const project = owner + (url.pathname.split('/')[1] || host).toLowerCase() + '/';
    if (options.whitelist?.length && !options.whitelist.some(entry =>
      [owner, project].includes(entry.toLowerCase())
    )) return { ok: false, reason: 'host', host };
    return { ok: true, target: { href: url.href, original: url.href, host, mode: 'pages' } };
  }
  const host = canonicalHost(url.hostname);
  if (!isAllowedHost(host)) {
    return { ok: false, reason: 'host', host, href: url.href };
  }

  const path = url.pathname;
  const original = url.toString();

  /** @type {Target | null} */
  let target = null;

  if (host === 'github.com') {
    if (RELEASE_PATH.test(path)) {
      target = { href: original, host, mode: 'asset', original };
    } else if (ARCHIVE_PATH.test(path)) {
      target = { href: original, host, mode: 'archive', original };
    } else if (BLOB_PATH.test(path) && url.searchParams.get('gh-view') !== '1') {
      // Only rewrite the third segment; an owner literally named "blob" must
      // not be touched.
      target = {
        href: `https://raw.githubusercontent.com${path.replace(
          /^\/([^/]+)\/([^/]+)\/blob\//,
          '/$1/$2/',
        )}`,
        host: 'raw.githubusercontent.com',
        mode: 'raw',
        original,
      };
    } else if (RAW_PAGE_PATH.test(path)) {
      target = {
        href: `https://raw.githubusercontent.com${path.replace(
          /^\/([^/]+)\/([^/]+)\/raw\//,
          '/$1/$2/',
        )}`,
        host: 'raw.githubusercontent.com',
        mode: 'raw',
        original,
      };
    } else if (GIT_PATH.test(path)) {
      const endpoint = /** @type {RegExpMatchArray} */ (path.match(GIT_PATH))[1];
      if (GIT_WRITE_ENDPOINTS.has(endpoint)) {
        return { ok: false, reason: 'push', href: original, host };
      }
      if (!GIT_READ_ENDPOINTS.has(endpoint)) {
        return { ok: false, reason: 'shape', href: original, host };
      }
      target = { href: original, host, mode: 'git', original };
    } else if (!url.port && repositoryPath(path)) {
      url.hostname = host;
      url.searchParams.delete('gh-view');
      target = { href: url.href, host, mode: 'page', original };
    } else if (!url.port && profilePath(path)) {
      url.hostname = host;
      url.searchParams.delete('gh-view');
      target = { href: url.href, host, mode: 'profile', original };
    } else {
      return { ok: false, reason: 'webpage', href: original, host };
    }
  } else if (host === 'codeload.github.com') {
    if (CODELOAD_PATH.test(path)) {
      target = { href: original, host, mode: 'codeload', original };
    } else {
      return { ok: false, reason: 'webpage', href: original, host };
    }
  } else if (host === 'raw.githubusercontent.com') {
    const segments = path.split('/').filter(Boolean);
    if (segments.length >= 3) {
      target = { href: original, host, mode: 'raw', original };
    } else {
      return { ok: false, reason: 'shape', href: original, host };
    }
  } else if (host === 'gist.githubusercontent.com') {
    const segments = path.split('/').filter(Boolean);
    if (segments.length >= 2) {
      target = { href: original, host, mode: 'gist', original };
    } else {
      return { ok: false, reason: 'shape', href: original, host };
    }
  } else if (host === 'gist.github.com') {
    if (GIST_RAW_PATH.test(path)) {
      target = {
        href: `https://gist.githubusercontent.com${path}`,
        host: 'gist.githubusercontent.com',
        mode: 'gist',
        original,
      };
    } else {
      return { ok: false, reason: 'webpage', href: original, host };
    }
  } else {
    // release-assets / objects / legacy release CDN: signed URLs, pass through.
    target = { href: original, host, mode: 'signed', original };
  }

  // Basic owner/repo sanity for github.com targets; keeps obviously broken
  // input from producing a confusing upstream 404.
  if (host === 'github.com') {
    const [, owner, repo] = path.split('/');
    if (
      !isOwnerOrRepo(owner || '') ||
      (target.mode !== 'profile' && !isOwnerOrRepo((repo || '').replace(/\.git$/, '')))
    ) {
      return { ok: false, reason: 'shape', href: original, host };
    }
  }

  if (options.whitelist && options.whitelist.length) {
    const scope = host === 'github.com' ? '/' + path.split('/').slice(1, 3).join('/').replace(/\.git$/, '') + '/' : original;
    const allowed = options.whitelist.some((entry) => scope.includes(entry));
    if (!allowed) {
      return { ok: false, reason: 'host', href: original, host };
    }
  }

  return { ok: true, target };
}

/**
 * Extract the upstream target from a request URL.
 *
 * @param {URL} requestUrl
 * @param {string} prefix
 * @returns {string | null} Path + search, or null when the prefix does not match.
 */
export function extractRawTarget(requestUrl, prefix) {
  const raw = requestUrl.pathname + requestUrl.search;
  if (prefix !== '/' && !raw.startsWith(prefix)) return null;
  let rest = raw.slice(prefix.length);
  rest = rest.replace(/^(https?):\/+/i, '$1://');
  return rest;
}
