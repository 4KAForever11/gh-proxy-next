import test from 'node:test';
import assert from 'node:assert/strict';
import { handleRequest } from '../src/app.js';
import { addRepositoryDetails, commitLink } from '../src/repository-details.js';
import { badgeSource, webLink } from '../src/web.js';
import { overviewLinks } from '../src/repository-controls.js';

const repo = 'owner/repo';
const href = 'https://github.com/' + repo;
const config = { prefix: '/gh/', whitelist: ['/owner/repo/'] };
const badge = '/actions/workflows/ci.yml/badge.svg?branch=main';

test('workflow images use the mount prefix and keep branch filters', async () => {
  const src = webLink(href + badge, href, config, true);
  assert.equal(src, '/gh/_static/github.com/owner/repo' + badge);
  const response = await handleRequest(new Request('https://proxy.test' + src), { PREFIX: '/gh/' }, {
    fetch: async (url, init) => {
      assert.equal(url, href + badge);
      assert.equal(init.redirect, 'manual');
      return new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml; charset=utf-8' } });
    },
  });
  assert.equal(await response.text(), '<svg/>');
  assert.match(response.headers.get('content-security-policy'), /sandbox/);
  assert.equal(webLink('https://github.com/other/repo' + badge, href, config, true), null);
});

test('static routes cannot fetch arbitrary github.com pages or serve HTML as an image', async () => {
  const get = path => handleRequest(new Request('https://proxy.test/_static/github.com/owner/repo' + path), {}, {
    fetch: async () => new Response('<html>', { headers: { 'content-type': 'text/html' } }),
  });
  assert.equal((await get('/settings')).status, 404);
  assert.equal((await get(badge)).status, 404);
});

test('workflow badges embed the actual SVG and fall back to a proxy URL on failure', async () => {
  const url = href + badge;
  const fallback = webLink(url, href, config, true);
  const headers = { 'content-type': 'image/svg+xml; charset=utf-8' };
  const svg = '<svg><title>Deploy - failing</title></svg>';
  const inline = await badgeSource(url, async (target, init) => {
    assert.equal(target, url);
    assert.equal(init.redirect, 'manual');
    return new Response(svg, { headers });
  }, fallback);
  assert.equal(await (await fetch(inline)).text(), svg);
  for (const fetcher of [
    () => { throw new Error('timeout'); },
    () => Response.redirect('https://example.org/'),
    () => new Response(svg, { status: 503, headers }),
    () => new Response(svg, { headers: { 'content-type': 'text/html' } }),
    () => new Response('<html>', { headers }),
    () => new Response('<svg>' + 'x'.repeat(16384) + '</svg>', { headers }),
  ]) assert.equal(await badgeSource(url, fetcher, fallback), fallback);
});

test('overview links use actual paths and refs and escape outline labels', () => {
  const file = { refName: 'feat/new', path: 'docs/LICENSE A', preferredFileType: 'license', tabName: 'MIT' };
  const overviewFiles = [file, { ...file, preferredFileType: 'security', path: '../secret' },
    { ...file, preferredFileType: 'readme', path: 'README.md', tabName: 'README',
      headerInfo: { toc: [{ text: '<img>', anchor: 'a"b' }] } }];
  const tree = { items: [{ path: 'src', contentType: 'directory' }, { path: 'a&b', contentType: 'file' }] };
  const json = JSON.stringify({ payload: { codeViewRepoRoute: { overview: { overviewFiles }, refInfo: { name: 'main' }, tree } } });
  const { links, outline, listing } = overviewLinks(json, '/gh/' + href);
  assert.ok(listing.includes('/tree/main/src">src/'));
  assert.ok(listing.includes('/blob/main/a%26b?gh-view=1">a&amp;b'));
  assert.equal(links.get('mit'), '/gh/' + href + '/blob/feat/new/docs/LICENSE%20A?gh-view=1');
  assert.equal(links.has('security'), false);
  assert.ok(outline.includes('href="#user-content-a%22b">&lt;img&gt;'));
  assert.equal(overviewLinks('{', href).links.size, 0);
});

test('source pages load only their own latest commit', async () => {
  const urls = [];
  const rewriter = { on() { return this; } };
  addRepositoryDetails(rewriter, repo, '/owner/repo/blob/main/src/app.js', config, async url => {
    urls.push(url);
    return Response.json({});
  });
  assert.deepEqual(urls, [href + '/latest-commit/main/src/app.js']);
});

test('commit text is escaped and links are built from the validated commit ID', () => {
  const oid = 'e'.repeat(40);
  const html = '<a href="https://example.net">fix &lt;img&gt; &amp; test</a><a>#2</a>';
  const output = commitLink({ oid, shortMessageHtmlLink: { value: html } }, '/repo');
  assert.ok(output.includes('/repo/commit/' + oid));
  assert.ok(output.includes('fix &lt;img&gt; &amp; test#2'));
  assert.equal(output.includes('example.net'), false);
  assert.equal(commitLink({ oid: 'not-valid' }, '/repo'), '');
});

test('directory metadata uses two public requests and tolerates a failed latest commit', async () => {
  const handlers = new Map();
  const rewriter = { on(selector, handler) { handlers.set(selector, handler); return this; } };
  const urls = [];
  addRepositoryDetails(rewriter, repo, '/owner/repo/tree/main/src', config, async (url, init) => {
    urls.push(url);
    assert.equal(init.redirect, 'manual');
    if (url.includes('latest-commit')) throw new Error('unavailable');
    return Response.json({ entries: { 'file.js': { oid: 'a'.repeat(40), date: '2026-02-10T00:00:00Z' } } });
  });
  const output = [];
  const element = { getAttribute: () => 'file.js', replace: value => output.push(value) };
  for (const handler of handlers.values()) await handler.element(element);
  assert.deepEqual(urls.sort(), [href + '/latest-commit/main/src', href + '/tree-commit-info/main/src']);
  assert.ok(output[0].includes('/commits'));
  assert.ok(output[1].includes('/commit/aaaaaaa'));
  assert.equal(output[2], '2026-02-10');
});
