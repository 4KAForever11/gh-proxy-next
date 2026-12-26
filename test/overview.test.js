import test from 'node:test';
import assert from 'node:assert/strict';
import { handleRequest } from '../src/app.js';

const origin = 'https://proxy.test';
const authorization = 'Bearer github_pat_' + 'x'.repeat(32);
function browse(path, fetch, extra = {}, env = {}) {
  return handleRequest(new Request(origin + '/gh/overview', {
    method: 'POST', headers: { origin, authorization, 'x-github-path': path, cookie: 'session=test', ...extra },
  }), { PREFIX: '/gh/', ...env }, { fetch });
}

test('overview limits authentication to fixed GitHub API requests and returns only public fields', async () => {
  const calls = [];
  const response = await browse('/owner/repo', async (url, init) => {
    calls.push({ url, init });
    return Response.json(calls.length === 1 ? { private: false, default_branch: 'main', extra: authorization }
      : [{ name: 'src', type: 'dir', url: 'https://other.test' }]);
  });
  assert.equal(response.status, 200);
  assert.deepEqual(calls.map(c => c.url), ['https://api.github.com/repos/owner/repo', 'https://api.github.com/repos/owner/repo/contents']);
  for (const { init } of calls) {
    assert.equal(init.redirect, 'manual');
    assert.equal(init.cache, 'no-store');
    assert.equal(init.headers.authorization, authorization);
    assert.equal(init.headers.cookie, undefined);
  }
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.has('access-control-allow-origin'), false);
  assert.deepEqual(await response.json(), { branch: 'main', items: [{ name: 'src', dir: true }] });
});

test('profiles expose only public repositories, with no account details', async () => {
  const response = await browse('/octocat', async url => Response.json(url.endsWith('/users/octocat')
    ? { name: 'Test', email: 'hidden', plan: 'hidden' }
    : [{ private: true, name: 'private' }, { private: false, name: 'public' }]));
  assert.deepEqual(await response.json(), { name: 'Test', items: [{ name: 'public' }] });
});

test('requests outside the allowed HTTPS origin and scope do not send credentials', async () => {
  let calls = 0;
  const fetch = async () => { calls++; return Response.json({}); };
  for (const path of ['/login', '/a/..', '/a/b/issues', '/a/b?x', '//other.test', '/a/b.git']) {
    assert.ok([400,403].includes((await browse(path, fetch)).status));
  }
  assert.equal((await browse('/a/b', fetch, {}, { WHITELIST: '/other/' })).status, 403);
  assert.equal((await browse('/a', fetch, { origin: 'https://other.test' })).status, 403);
  assert.equal((await browse('/a', fetch, { authorization: 'Basic xx' })).status, 401);
  assert.equal((await handleRequest(new Request(origin + '/overview'), {}, { fetch })).status, 405);
  assert.equal((await handleRequest(new Request('http://proxy.test/overview', {
    method: 'POST', headers: { authorization, origin: 'http://proxy.test', 'x-github-path': '/a' },
  }), {}, { fetch })).status, 403);
  assert.equal(calls, 0);
});

test('API failures, private repositories and redirects never disclose upstream details', async () => {
  for (const [status, expected] of [[200,404], [302,502], [401,401], [403,429], [429,429], [500,502]]) {
    let calls = 0;
    const response = await browse('/a/b', async () => {
      calls++;
      return Response.json({ private: true, message: authorization }, {
        status, headers: { 'x-ratelimit-remaining': '0', location: 'https://other.test' },
      });
    });
    assert.equal(calls, 1);
    assert.equal(response.status, expected);
    assert.deepEqual(await response.json(), {});
  }
});

test('web rate limits offer an overview with no query or credentials, downloads stay anonymous', async () => {
  const seen = [];
  const get = path => handleRequest(new Request(origin + '/gh/https://github.com' + path, { headers: { authorization } }),
    { PREFIX: '/gh/' }, { fetch: async (url, init) => {
      seen.push(new Headers(init.headers).get('authorization'));
      return new Response('test', { status: url.includes('raw.githubusercontent.com') ? 200 : 429 });
    } });
  for (const path of ['/owner', '/owner/repo']) {
    const response = await get(path + '?private=query');
    assert.equal(response.status, 429);
    const html = await response.text();
    assert.ok(html.includes('/gh/#overview=' + encodeURIComponent(path)));
    assert.ok(!html.includes('private=query'));
  }
  assert.equal((await get('/owner/repo/raw/main/a')).status, 200);
  assert.deepEqual(seen, [null, null, null]);
});
