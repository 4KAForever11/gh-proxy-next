import { parseTarget } from './router.js';

const headers = {
  'cache-control': 'private, no-store',
  'x-content-type-options': 'nosniff',
  'cross-origin-resource-policy': 'same-origin',
};

function reply(status, data = {}) {
  return Response.json(data, { status, headers });
}

// Accept only a public profile or repository root. Never interpret user input
// as an API URL, and never replay a token across a redirect.
export async function overview(request, config, fetcher = fetch) {
  const url = new URL(request.url);
  if (request.method !== 'POST') return reply(405);
  if (url.protocol !== 'https:' || request.headers.get('origin') !== url.origin) return reply(403);
  const auth = request.headers.get('authorization');
  if (!/^Bearer github_pat_[A-Za-z0-9_]{20,255}$/.test(auth || '')) return reply(401);
  const path = request.headers.get('x-github-path') || '';
  if (!/^\/[\w.-]{1,39}(?:\/[\w.-]{1,100})?$/.test(path)) return reply(400);
  const target = 'https://github.com' + path;
  const parsed = parseTarget(target, config);
  if (!parsed.ok || !['profile', 'page'].includes(parsed.target.mode) ||
      new URL(target).pathname !== path) return reply(403);
  const profile = parsed.target.mode === 'profile';
  const route = (profile ? '/users' : '/repos') + path;
  async function get(suffix = '') {
    const response = await fetcher('https://api.github.com' + route + suffix, {
      redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(10000),
      headers: { authorization: auth, accept: 'application/vnd.github+json', 'user-agent': 'gh-proxy-next' },
    });
    if (response.status !== 200) {
      const limited = response.status === 429 || (response.status === 403 &&
        (response.headers.get('x-ratelimit-remaining') === '0' || response.headers.has('retry-after')));
      if (limited) throw 429;
      throw [401, 403, 404].includes(response.status) ? response.status : 502;
    }
    return response.json();
  }

  try {
    const info = await get();
    if (!profile && info.private !== false) return reply(404);
    const result = profile
      ? { name: info.name, description: info.bio, repos: info.public_repos, followers: info.followers }
      : { description: info.description, stars: info.stargazers_count, forks: info.forks_count,
          branch: info.default_branch, language: info.language };
    try {
      const items = await get(profile ? '/repos?sort=updated&per_page=100' : '/contents');
      result.items = profile
        ? items.filter(item => item.private === false && /^[\w.-]+$/.test(item.name) &&
            parseTarget(target + '/' + item.name, config).ok).map(item => ({ name: item.name }))
        : items.map(item => ({ name: item.name, dir: item.type === 'dir' }));
    } catch (status) {
      if (status !== 404 || profile) throw status;
      result.items = [];
    }
    return reply(200, result);
  } catch (status) {
    return reply([401, 403, 404, 429].includes(status) ? status : 502);
  }
}
