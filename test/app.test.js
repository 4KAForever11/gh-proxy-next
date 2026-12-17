import test from 'node:test';
import assert from 'node:assert/strict';

import { handleRequest } from '../src/app.js';
import { normalizePrefix, readConfig } from '../src/config.js';

function fetchReturning(body, status = 200, headers = {}) {
  return async () => new Response(body, { status, headers });
}

test('landing page is served at the root', async () => {
  const response = await handleRequest(new Request('https://proxy.test/'), {});
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/html/);
  const html = await response.text();
  assert.match(html, /GitHub 文件加速/);
  assert.match(html, /healthz/);
});

test('HEAD landing page has no body', async () => {
  const response = await handleRequest(new Request('https://proxy.test/', { method: 'HEAD' }), {});
  assert.equal(response.status, 200);
  assert.equal(response.body, null);
});

test('landing page links the project repository below the footer', async () => {
  const html = await (await handleRequest(new Request('https://proxy.test/'), {})).text();
  assert.match(html, /<\/footer>\s*<p class="visitors" hidden>.*累计访客.*<\/p>\s*<p class="repo">/);
  assert.match(html, /href="https:\/\/github\.com\/4KAForever11\/gh-proxy-next"/);
});

test('the URL input starts empty on every visit', async () => {
  const html = await (await handleRequest(new Request('https://proxy.test/'), {})).text();
  const start = html.indexOf('id="url"');
  assert.notEqual(start, -1);
  const input = html.slice(start, html.indexOf('>', start));
  assert.doesNotMatch(input, /value=/);
  assert.doesNotMatch(html, /getItem\('gh-proxy-next:last'\)/);
  assert.doesNotMatch(html, /setItem\('gh-proxy-next:last'/);
});

test('health endpoint returns JSON', async () => {
  const response = await handleRequest(new Request('https://proxy.test/healthz'), {
    VERSION: '9.9.9',
  });
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.ok, true);
  assert.equal(payload.version, '9.9.9');
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
});

test('legacy ?q= links are redirected to the path form', async () => {
  const response = await handleRequest(
    new Request('https://proxy.test/?q=https://github.com/o/r/archive/main.zip'),
    {},
  );
  assert.equal(response.status, 301);
  assert.equal(
    response.headers.get('location'),
    'https://proxy.test/https://github.com/o/r/archive/main.zip',
  );
});

test('a valid download is proxied', async () => {
  const response = await handleRequest(
    new Request('https://proxy.test/https://github.com/o/r/releases/download/v1/app.zip'),
    {},
    { fetch: fetchReturning('zip', 200, { 'content-type': 'application/zip' }) },
  );
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'zip');
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
});

test('GitHub web pages explain that they are not files', async () => {
  const response = await handleRequest(new Request('https://proxy.test/https://github.com/o/r'), {});
  assert.equal(response.status, 400);
  assert.match(await response.text(), /这是网页，不是文件/);
});

test('unknown hosts are rejected before any upstream call', async () => {
  let called = false;
  const response = await handleRequest(
    new Request('https://proxy.test/https://example.com/payload'),
    {},
    {
      fetch: async () => {
        called = true;
        return new Response('nope');
      },
    },
  );
  assert.equal(response.status, 400);
  assert.equal(called, false);
});

test('push requests are rejected', async () => {
  const response = await handleRequest(
    new Request('https://proxy.test/https://github.com/o/r.git/git-receive-pack', { method: 'POST' }),
    {},
  );
  assert.equal(response.status, 405);
  assert.match(await response.text(), /不支持 push/);
});

test('unsupported methods get a 405', async () => {
  const response = await handleRequest(
    new Request('https://proxy.test/https://github.com/o/r/archive/main.zip', { method: 'PUT' }),
    {},
  );
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'GET, HEAD, POST, OPTIONS');
});

test('OPTIONS preflight advertises CORS', async () => {
  const response = await handleRequest(
    new Request('https://proxy.test/https://github.com/o/r/archive/main.zip', { method: 'OPTIONS' }),
    {},
  );
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.match(response.headers.get('access-control-allow-methods'), /GET/);
});

test('whitelist blocks other repositories with a 403', async () => {
  const response = await handleRequest(
    new Request('https://proxy.test/https://github.com/other/repo/archive/main.zip'),
    { WHITELIST: '/owner/' },
  );
  assert.equal(response.status, 403);
  assert.match(await response.text(), /白名单/);
});

test('mount prefix is respected', async () => {
  const env = { PREFIX: '/gh/' };

  const redirect = await handleRequest(new Request('https://proxy.test/gh'), env);
  assert.equal(redirect.status, 308);
  assert.equal(redirect.headers.get('location'), 'https://proxy.test/gh/');

  const landing = await handleRequest(new Request('https://proxy.test/gh/'), env);
  assert.equal(landing.status, 200);
  assert.match(await landing.text(), /GitHub 文件加速/);

  const health = await handleRequest(new Request('https://proxy.test/gh/healthz'), env);
  assert.equal(health.status, 200);

  const proxied = await handleRequest(
    new Request('https://proxy.test/gh/https://github.com/o/r/archive/main.zip'),
    env,
    { fetch: fetchReturning('zip', 200) },
  );
  assert.equal(proxied.status, 200);
});

test('prefix normalisation', () => {
  assert.equal(normalizePrefix(undefined), '/');
  assert.equal(normalizePrefix(''), '/');
  assert.equal(normalizePrefix('gh'), '/gh/');
  assert.equal(normalizePrefix('/gh'), '/gh/');
  assert.equal(normalizePrefix('//gh//'), '/gh/');
});

test('config defaults and overrides', () => {
  const defaults = readConfig({});
  assert.equal(defaults.prefix, '/');
  assert.equal(defaults.whitelist.length, 0);
  assert.equal(defaults.maxRedirects, 8);

  const custom = readConfig({ PREFIX: '/p/', WHITELIST: '/a/, /b/', MAX_REDIRECTS: '99' });
  assert.equal(custom.prefix, '/p/');
  assert.deepEqual(custom.whitelist, ['/a/', '/b/']);
  assert.equal(custom.maxRedirects, 20);
});
