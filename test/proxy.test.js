import test from 'node:test';
import assert from 'node:assert/strict';

import { buildUpstreamHeaders, proxyTarget, ProxyError, rewriteLocation } from '../src/proxy.js';
import { parseTarget } from '../src/router.js';
import { readConfig } from '../src/config.js';
import { handleRequest } from '../src/app.js';
import { webLink } from '../src/web.js';

const repository = 'https://github.com/owner/repo';

test('repository navigation preserves mount, hash and download semantics', () => {
  const mounted = readConfig({ PREFIX: '/gh/' });
  const link = value => webLink(value, repository, mounted);
  assert.equal(link('/owner/repo/tree/main/src'), '/gh/' + repository + '/tree/main/src');
  assert.equal(link('/owner/repo/blob/main/a.js#L7'), '/gh/' + repository + '/blob/main/a.js?gh-view=1#L7');
  assert.equal(link('/owner/repo/releases/download/v1/a.zip'), '/gh/' + repository + '/releases/download/v1/a.zip');
  assert.equal(link('#usage'), '#usage');
  assert.equal(link('https://example.org/docs'), 'https://example.org/docs');
  assert.equal(link('javascript:void(0)'), null);
  assert.equal(link('https://github.githubassets.com/assets/primer.css'), '/gh/_static/github.githubassets.com/assets/primer.css');
});

test('profile navigation stays inside the proxy and leaves GitHub pages external', () => {
  const mounted = readConfig({ PREFIX: '/gh/' });
  const profile = 'https://github.com/4KAForever11';
  const link = value => webLink(value, profile, mounted);
  assert.equal(link('/4KAForever11?tab=repositories'), '/gh/' + profile + '?tab=repositories');
  assert.equal(link('?achievement=pull-shark&amp;tab=achievements'), '/gh/' + profile + '?achievement=pull-shark&tab=achievements');
  assert.equal(link('/4KAForever11/gh-proxy-next'), '/gh/https://github.com/4KAForever11/gh-proxy-next');
  assert.equal(link('/other'), '/gh/https://github.com/other');
  assert.equal(link('/login'), 'https://github.com/login');
  assert.equal(link('/settings/profile'), 'https://github.com/settings/profile');
  assert.equal(link('https://avatars.githubusercontent.com/u/152171506?v=4'), '/gh/_static/avatars.githubusercontent.com/u/152171506?v=4');
});

test('public HTML requests omit cookies and authorization and validate redirects', async () => {
  const request = new Request('https://proxy.test/gh/' + repository, {
    headers: { authorization: 'unused', cookie: 'unused' },
  });
  const run = location => handleRequest(request, { PREFIX: '/gh/', WHITELIST: '/owner/repo/' }, {
    fetch: async (url, init) => {
      assert.equal(url, repository);
      assert.equal(init.redirect, 'manual');
      const headers = new Headers(init.headers);
      assert.equal(headers.has('cookie'), false);
      assert.equal(headers.has('authorization'), false);
      return new Response(null, { status: 301, headers: { location } });
    },
  });
  const redirect = await run('/owner/repo/tree/main');
  assert.equal(redirect.headers.get('location'), '/gh/' + repository + '/tree/main');
  assert.equal((await run('https://example.org')).status, 502);
  assert.equal((await run('/other/repo')).status, 502);
});

test('repository pages and static resources only support read access', async () => {
  const run = (path, method) => handleRequest(new Request('https://proxy.test/' + path, { method }), {}, {
    fetch: async () => { throw new Error('unexpected upstream call'); },
  });
  assert.equal((await run(repository, 'POST')).status, 405);
  assert.equal((await run('_static/avatars.githubusercontent.com/u/1', 'POST')).status, 405);
  assert.equal((await run('_static/example.org/test.css', 'GET')).status, 404);
});

test('assets use a restricted content type and drop upstream cookies', async () => {
  const run = type => handleRequest(new Request('https://proxy.test/_static/github.githubassets.com/assets/test.css'), {}, {
    fetch: async () => new Response('body{}', { headers: { 'content-type': type, 'set-cookie': 'unused' } }),
  });
  assert.equal((await run('text/html')).status, 404);
  const css = await run('text/css; charset=utf-8');
  assert.equal(css.status, 200);
  assert.equal(css.headers.has('set-cookie'), false);
  assert.equal(await css.text(), 'body{}');
});

const config = readConfig({});

function targetFor(url) {
  const parsed = parseTarget(url);
  assert.equal(parsed.ok, true, url);
  return parsed.target;
}

function requestFor(url, init = {}) {
  return new Request(url, init);
}

test('response is streamed back with CORS and unsafe headers removed', async () => {
  const upstream = new Response('hello', {
    status: 200,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'set-cookie': 'session=secret',
      'content-security-policy': "default-src 'none'",
      'strict-transport-security': 'max-age=1',
      'content-disposition': 'attachment; filename="a.txt"',
    },
  });

  const response = await proxyTarget(
    requestFor('https://proxy.test/https://raw.githubusercontent.com/o/r/main/a.txt'),
    targetFor('https://raw.githubusercontent.com/o/r/main/a.txt'),
    config,
    { fetch: async () => upstream },
  );

  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'hello');
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.equal(response.headers.get('content-disposition'), 'attachment; filename="a.txt"');
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal(response.headers.get('content-security-policy'), null);
  assert.equal(response.headers.get('strict-transport-security'), null);
});

test('release downloads follow GitHub redirects to the asset CDN', async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, init });
    if (calls.length === 1) {
      return new Response(null, {
        status: 302,
        headers: {
          location: 'https://release-assets.githubusercontent.com/blob?sig=abc',
          'content-disposition': 'attachment; filename="app.zip"',
        },
      });
    }
    return new Response('zip-bytes', {
      status: 200,
      headers: { 'content-type': 'application/octet-stream' },
    });
  };

  const response = await proxyTarget(
    requestFor('https://proxy.test/https://github.com/o/r/releases/download/v1/app.zip'),
    targetFor('https://github.com/o/r/releases/download/v1/app.zip'),
    config,
    { fetch: fakeFetch },
  );

  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'zip-bytes');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, 'https://github.com/o/r/releases/download/v1/app.zip');
  assert.equal(calls[1].url, 'https://release-assets.githubusercontent.com/blob?sig=abc');
  assert.equal(calls[0].init.redirect, 'manual');
});

test('redirects to non-GitHub hosts are refused', async () => {
  const fakeFetch = async () =>
    new Response(null, { status: 302, headers: { location: 'https://evil.example/payload' } });

  await assert.rejects(
    proxyTarget(
      requestFor('https://proxy.test/https://github.com/o/r/archive/main.zip'),
      targetFor('https://github.com/o/r/archive/main.zip'),
      config,
      { fetch: fakeFetch },
    ),
    (error) => error instanceof ProxyError && error.code === 'blocked-redirect',
  );
});

test('redirect loops are capped', async () => {
  const fakeFetch = async () =>
    new Response(null, { status: 302, headers: { location: 'https://github.com/o/r/archive/main.zip' } });

  await assert.rejects(
    proxyTarget(
      requestFor('https://proxy.test/https://github.com/o/r/archive/main.zip'),
      targetFor('https://github.com/o/r/archive/main.zip'),
      { ...config, maxRedirects: 3 },
      { fetch: fakeFetch },
    ),
    (error) => error instanceof ProxyError && error.code === 'too-many-redirects',
  );
});

test('range and conditional headers are forwarded', async () => {
  let seen;
  const fakeFetch = async (_url, init) => {
    seen = init.headers;
    return new Response('partial', { status: 206, headers: { 'content-range': 'bytes 0-6/100' } });
  };

  const response = await proxyTarget(
    requestFor('https://proxy.test/https://raw.githubusercontent.com/o/r/main/file.bin', {
      headers: { range: 'bytes=0-6', 'if-none-match': '"abc"' },
    }),
    targetFor('https://raw.githubusercontent.com/o/r/main/file.bin'),
    config,
    { fetch: fakeFetch },
  );

  assert.equal(response.status, 206);
  assert.equal(response.headers.get('content-range'), 'bytes 0-6/100');
  assert.equal(seen.get('range'), 'bytes=0-6');
  assert.equal(seen.get('if-none-match'), '"abc"');
});

test('authorization is forwarded for git but not for downloads', () => {
  const gitRequest = requestFor('https://proxy.test/https://github.com/o/r.git/info/refs', {
    headers: { authorization: 'Basic dXNlcjp0b2tlbg==' },
  });
  const gitHeaders = buildUpstreamHeaders(gitRequest, targetFor('https://github.com/o/r.git/info/refs'));
  assert.equal(gitHeaders.get('authorization'), 'Basic dXNlcjp0b2tlbg==');

  const downloadRequest = requestFor('https://proxy.test/https://github.com/o/r/archive/main.zip', {
    headers: { authorization: 'Basic dXNlcjp0b2tlbg==' },
  });
  const downloadHeaders = buildUpstreamHeaders(
    downloadRequest,
    targetFor('https://github.com/o/r/archive/main.zip'),
  );
  assert.equal(downloadHeaders.get('authorization'), null);
});

test('cookies and Cloudflare headers are never forwarded', () => {
  const request = requestFor('https://proxy.test/https://raw.githubusercontent.com/o/r/main/a', {
    headers: { cookie: 'a=b', 'cf-connecting-ip': '1.2.3.4', 'x-forwarded-for': '1.2.3.4' },
  });
  const headers = buildUpstreamHeaders(request, targetFor('https://raw.githubusercontent.com/o/r/main/a'));
  assert.equal(headers.get('cookie'), null);
  assert.equal(headers.get('cf-connecting-ip'), null);
  assert.equal(headers.get('x-forwarded-for'), null);
});

test('HEAD requests return no body', async () => {
  const response = await proxyTarget(
    requestFor('https://proxy.test/https://raw.githubusercontent.com/o/r/main/a', { method: 'HEAD' }),
    targetFor('https://raw.githubusercontent.com/o/r/main/a'),
    config,
    { fetch: async () => new Response(null, { status: 200, headers: { 'content-length': '123' } }) },
  );
  assert.equal(response.status, 200);
  assert.equal(response.body, null);
});

test('304 responses keep a null body', async () => {
  const response = await proxyTarget(
    requestFor('https://proxy.test/https://raw.githubusercontent.com/o/r/main/a'),
    targetFor('https://raw.githubusercontent.com/o/r/main/a'),
    config,
    { fetch: async () => new Response(null, { status: 304 }) },
  );
  assert.equal(response.status, 304);
  assert.equal(response.body, null);
});

test('unreplayable POST redirects are handed back inside the proxy', async () => {
  const fakeFetch = async () =>
    new Response(null, {
      status: 307,
      headers: { location: 'https://github.com/o/r.git/git-upload-pack' },
    });

  const response = await proxyTarget(
    requestFor('https://proxy.test/https://github.com/o/r.git/git-upload-pack', {
      method: 'POST',
      body: 'want 1234\n',
      headers: { 'content-type': 'application/x-git-upload-pack-request' },
    }),
    targetFor('https://github.com/o/r.git/git-upload-pack'),
    config,
    { fetch: fakeFetch },
  );

  assert.equal(response.status, 307);
  assert.equal(
    response.headers.get('location'),
    'https://proxy.test/https://github.com/o/r.git/git-upload-pack',
  );
});

test('rewriteLocation leaves foreign hosts alone', () => {
  assert.equal(
    rewriteLocation('https://example.com/x', 'https://proxy.test', '/'),
    'https://example.com/x',
  );
  assert.equal(
    rewriteLocation('https://github.com/o/r', 'https://proxy.test', '/gh/'),
    'https://proxy.test/gh/https://github.com/o/r',
  );
});

test('a dropped connection is retried once for bodiless requests', async () => {
  let calls = 0;
  const flaky = async () => {
    calls += 1;
    if (calls === 1) throw new TypeError('Network connection lost.');
    return new Response('ok', { status: 200 });
  };

  const response = await proxyTarget(
    requestFor('https://proxy.test/https://raw.githubusercontent.com/o/r/main/a'),
    targetFor('https://raw.githubusercontent.com/o/r/main/a'),
    config,
    { fetch: flaky },
  );

  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'ok');
  assert.equal(calls, 2);
});

test('a streamed POST body is never replayed after a network error', async () => {
  let calls = 0;
  const failing = async () => {
    calls += 1;
    throw new TypeError('Network connection lost.');
  };

  await assert.rejects(
    proxyTarget(
      requestFor('https://proxy.test/https://github.com/o/r.git/git-upload-pack', {
        method: 'POST',
        body: 'pack-bytes',
        headers: { 'content-type': 'application/x-git-upload-pack-request' },
      }),
      targetFor('https://github.com/o/r.git/git-upload-pack'),
      config,
      { fetch: failing },
    ),
    (error) => error instanceof ProxyError && error.code === 'upstream',
  );
  assert.equal(calls, 1);
});

test('persistent connection failures surface as a 502', async () => {
  const failing = async () => {
    throw new TypeError('Network connection lost.');
  };

  await assert.rejects(
    proxyTarget(
      requestFor('https://proxy.test/https://raw.githubusercontent.com/o/r/main/a'),
      targetFor('https://raw.githubusercontent.com/o/r/main/a'),
      config,
      { fetch: failing },
    ),
    (error) => error instanceof ProxyError && error.status === 502,
  );
});
