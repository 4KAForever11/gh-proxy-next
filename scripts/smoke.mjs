#!/usr/bin/env node
/**
 * Post-deployment smoke test.
 *
 *   node scripts/smoke.mjs https://gh-proxy.example.workers.dev
 *   node scripts/smoke.mjs https://example.com/gh --prefix /gh/
 *
 * Hits real GitHub through the deployed Worker. Exits non-zero on the first
 * failed check so CI can gate a release on it.
 */

const args = process.argv.slice(2);
const base = args.find((arg) => /^https?:\/\//.test(arg));
const prefixFlag = args.indexOf('--prefix');
const prefix = prefixFlag >= 0 ? args[prefixFlag + 1] : '/';

if (!base) {
  console.error('usage: node scripts/smoke.mjs <base-url> [--prefix /gh/]');
  process.exit(2);
}

const origin = base.replace(/\/+$/, '');
const mount = prefix.endsWith('/') ? prefix : `${prefix}/`;
const url = (target) => `${origin}${mount}${target}`;

const ARCHIVE = 'https://github.com/octocat/Hello-World/archive/master.zip';
const RAW = 'https://raw.githubusercontent.com/octocat/Hello-World/master/README';

let failures = 0;

async function check(name, fn) {
  const started = Date.now();
  try {
    const detail = await fn();
    console.log(`ok   ${name}${detail ? ` — ${detail}` : ''} (${Date.now() - started}ms)`);
  } catch (error) {
    failures += 1;
    console.error(`FAIL ${name} — ${error instanceof Error ? error.message : String(error)}`);
  }
}

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

await check('healthz reports ok', async () => {
  const response = await fetch(`${origin}${mount}healthz`, { signal: AbortSignal.timeout(10_000) });
  expect(response.status === 200, `status ${response.status}`);
  const payload = await response.json();
  expect(payload.ok === true, `payload.ok=${payload.ok}`);
  return `version ${payload.version}`;
});

await check('landing page renders', async () => {
  const response = await fetch(`${origin}${mount}`, { signal: AbortSignal.timeout(10_000) });
  expect(response.status === 200, `status ${response.status}`);
  const html = await response.text();
  expect(html.includes('<form') || html.includes('textarea'), 'no input control found');
  return `${html.length} bytes`;
});

await check('archive download works', async () => {
  const response = await fetch(url(ARCHIVE), { signal: AbortSignal.timeout(30_000) });
  expect(response.status === 200, `status ${response.status}`);
  const buffer = new Uint8Array(await response.arrayBuffer());
  expect(buffer.length > 0, 'empty body');
  expect(buffer[0] === 0x50 && buffer[1] === 0x4b, 'body is not a zip');
  return `${buffer.length} bytes, zip magic ok`;
});

await check('range request returns 206', async () => {
  const response = await fetch(url(RAW), {
    headers: { range: 'bytes=0-4' },
    signal: AbortSignal.timeout(15_000),
  });
  expect(response.status === 206, `status ${response.status}`);
  expect(response.headers.get('content-range')?.startsWith('bytes 0-4/'), 'missing content-range');
  const text = await response.text();
  expect(text === 'Hello', `body was ${JSON.stringify(text)}`);
  return 'partial content ok';
});

await check('CORS preflight', async () => {
  const response = await fetch(url(ARCHIVE), {
    method: 'OPTIONS',
    signal: AbortSignal.timeout(10_000),
  });
  expect(response.status === 204, `status ${response.status}`);
  expect(response.headers.get('access-control-allow-origin') === '*', 'missing CORS header');
  return '204 + ACAO *';
});

await check('repository page has proxied links and no scripts', async () => {
  const response = await fetch(url('https://github.com/octocat/Hello-World'), {
    signal: AbortSignal.timeout(10_000),
  });
  expect(response.status === 200, 'repository unavailable');
  const html = await response.text();
  expect(html.includes('/https://github.com/octocat/Hello-World/blob/'), 'missing file links');
  expect(!html.includes('<script'), 'unexpected script');
  return 'read-only HTML';
});

await check('profile page has proxied links and no scripts', async () => {
  const response = await fetch(url('https://github.com/octocat'), {
    signal: AbortSignal.timeout(10_000),
  });
  expect(response.status === 200, `profile unavailable (status ${response.status})`);
  const html = await response.text();
  expect(html.includes('/https://github.com/octocat?tab=repositories'), 'missing profile tab links');
  expect(!html.includes('<script'), 'unexpected script');
  return 'read-only profile HTML';
});

await check('foreign host is refused', async () => {
  const response = await fetch(url('https://example.com/'), { signal: AbortSignal.timeout(10_000) });
  expect(response.status === 400, `expected 400, got ${response.status}`);
  return 'allowlist enforced';
});

console.log('');
if (failures > 0) {
  console.error(`${failures} check(s) failed against ${origin}`);
  process.exit(1);
}
console.log(`all checks passed against ${origin}`);
