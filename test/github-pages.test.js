import test from 'node:test';
import assert from 'node:assert/strict';
import { handleRequest } from '../src/app.js';
import { pagesLink, pagesCss } from '../src/github-pages.js';

const site = 'https://alice.github.io';
const base = site + '/docs/';
const config = { prefix: '/gh/' };
function request(path, fetch, init = {}) {
  return handleRequest(new Request('https://proxy.test/gh/' + site + path, init), { PREFIX: '/gh/' }, { fetch });
}

test('Pages links preserve the project, prefix, fragments and third-party destinations', () => {
  assert.equal(pagesLink('#doc/Home', base, config), '#doc/Home');
  assert.equal(pagesLink('guide.html?q=1&amp;x=y#part', base, config), '/gh/' + base + 'guide.html?q=1&x=y#part');
  assert.equal(pagesLink('/icon.png', base, config), '/gh/' + site + '/icon.png');
  assert.equal(pagesLink('//alice.github.io/docs/', base, config), '/gh/' + base);
  assert.equal(pagesLink('https://github.com/alice/docs/releases', base, config, true), '/gh/https://github.com/alice/docs/releases');
  assert.equal(pagesLink('https://fonts.example.com/a', base, config), 'https://fonts.example.com/a');
  const css = '@import "theme.css";.icon{background:url(/icon.png)}';
  assert.equal(pagesCss(css, base, config), '@import "theme.css";.icon{background:url(/gh/' + site + '/icon.png)}');
});

test('Pages assets have an isolated origin and do not inherit cookies or credentials', async () => {
  let sent;
  const response = await request('/docs/app.js?v=2', async (href, options) => {
    sent = { href, options };
    return new Response('window.ready = true;', { headers: {
      'content-type': 'application/javascript', 'set-cookie': 'session=secret',
      'service-worker-allowed': '/', 'content-security-policy': 'sandbox allow-same-origin',
    } });
  }, { headers: { cookie: 'test=1', authorization: 'Bearer test' } });
  assert.equal(sent.href, base + 'app.js?v=2');
  assert.equal(sent.options.redirect, 'manual');
  assert.equal(sent.options.headers.has('authorization'), false);
  assert.equal(sent.options.headers.has('cookie'), false);
  assert.equal(response.headers.has('set-cookie'), false);
  assert.equal(response.headers.has('service-worker-allowed'), false);
  assert.match(response.headers.get('content-security-policy'), /sandbox allow-scripts/);
  assert.doesNotMatch(response.headers.get('content-security-policy'), /allow-same-origin/);
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.equal(await response.text(), 'window.ready = true;');
});

test('Pages serves stylesheet resources and HEAD requests', async () => {
  const fetch = async (_, { method }) => new Response(method === 'HEAD' ? null : 'body{background:url(/docs/photo.png)}',
    { headers: { 'content-type': 'text/css; charset=utf-8' } });
  assert.equal(await (await request('/docs/css/main.css', fetch)).text(), 'body{background:url(/gh/' + base + 'photo.png)}');
  assert.equal((await request('/docs/', fetch, { method: 'HEAD' })).body, null);
});

test('Pages redirects stay on the original site and respect the mount path', async () => {
  const redirect = location => async () => new Response(null, { status: 301, headers: { location } });
  const res = await request('/docs', redirect('/docs/'));
  assert.equal(res.headers.get('location'), '/gh/' + base);
  for (const location of ['https://example.com', '//bob.github.io/', 'https://alice.github.io:444/']) {
    assert.equal((await request('/docs', redirect(location))).status, 502);
  }
});

test('Pages blocks mutations and service worker registration before fetching', async () => {
  let calls = 0;
  const fetch = async () => { calls++; return new Response(); };
  assert.equal((await request('/docs/', fetch, { method: 'POST' })).status, 405);
  assert.equal((await request('/worker.js', fetch, { headers: { 'service-worker': 'script' } })).status, 403);
  assert.equal((await request('', fetch)).headers.get('location'), '/gh/' + site + '/');
  assert.equal(calls, 0);
});
