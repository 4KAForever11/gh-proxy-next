import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { handleRequest } from '../src/app.js';
import { VisitorCounter } from '../src/visitors.js';

async function renderCount(env, fetch) {
  const response = await handleRequest(new Request('https://proxy.test/gh/?private=1'), { PREFIX: '/gh/', ...env });
  const html = await response.text();
  const script = html.slice(html.indexOf('async function visitorCount'), html.indexOf('showVisitors().catch'));
  const value = { parentElement: { hidden: true } };
  const run = new Function('fetch', 'ORIGIN', 'PREFIX', 'document', 'localStorage', script + 'return showVisitors();');
  await run(fetch, 'https://proxy.test', '/gh/', { getElementById: () => value }, { getItem: () => 'existing' });
  return value;
}

test('dashboard build shows site UV without sending private URL or cookies', async () => {
  const value = await renderCount({}, async (url, options) => {
    assert.equal(url, 'https://cdn.busuanzi.cc/api.php');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.deepEqual(JSON.parse(options.body), { url: 'https://proxy.test/gh/', referrer: '' });
    return Response.json({ busuanzi_site_uv: 1234, busuanzi_site_pv: 5678 });
  });
  assert.equal(value.textContent, '1,234');
  assert.equal(value.parentElement.hidden, false);
});

test('bound site uses only its own counter even on failure', async () => {
  const value = await renderCount({ VISITORS: {} }, async url => {
    assert.equal(url, '/gh/visitors');
    return new Response(null, { status: 503 });
  });
  assert.equal(value.parentElement.hidden, true);
});

function visit(id, origin = 'https://proxy.test') {
  return new Request('https://proxy.test/gh/visitors', {
    method: 'POST', headers: { origin, 'X-Visitor-Id': id },
  });
}

test('mounted visitor counter counts a browser once across repeat visits', async (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const sql = {
    exec(query, ...params) {
      const rows = db.prepare(query).all(...params);
      return { one: () => rows[0] };
    },
  };
  const counter = new VisitorCounter({ storage: { sql } });
  const env = {
    PREFIX: '/gh/',
    VISITORS: {
      getByName(name) {
        assert.equal(name, 'proxy.test/gh/visitors');
        return { fetch: (...args) => counter.fetch(new Request(...args)) };
      },
    },
  };
  const first = crypto.randomUUID();
  for (const [id, count] of [[first, 1], [first, 1], [crypto.randomUUID(), 2], [first, 2]]) {
    const res = await handleRequest(visit(id), env);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await res.json(), { count });
  }
});

test('visitor endpoint validates requests and tolerates missing storage', async () => {
  const env = { PREFIX: '/gh/' };
  const id = crypto.randomUUID();
  assert.equal((await handleRequest(new Request(visit(id).url), env)).status, 405);
  assert.equal((await handleRequest(visit('bad'), env)).status, 400);
  assert.equal((await handleRequest(visit(id, 'https://other.test'), env)).status, 403);
  assert.equal((await handleRequest(visit(id), env)).status, 204);
});
