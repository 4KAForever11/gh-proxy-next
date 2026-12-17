import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { handleRequest } from '../src/app.js';
import { VisitorCounter } from '../src/visitors.js';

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
