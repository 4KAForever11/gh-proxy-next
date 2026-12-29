import test from 'node:test';
import assert from 'node:assert/strict';

import { extractRawTarget, parseTarget, isAllowedHost } from '../src/router.js';

test('release asset URLs pass through unchanged', () => {
  const result = parseTarget('https://github.com/cli/cli/releases/download/v2.40.0/gh_2.40.0_windows_amd64.zip');
  assert.equal(result.ok, true);
  assert.equal(result.target.mode, 'asset');
  assert.equal(
    result.target.href,
    'https://github.com/cli/cli/releases/download/v2.40.0/gh_2.40.0_windows_amd64.zip',
  );
});

test('latest release download is recognised', () => {
  const result = parseTarget('https://github.com/owner/repo/releases/latest/download/app.zip');
  assert.equal(result.ok, true);
  assert.equal(result.target.mode, 'asset');
});

test('scheme-less input and collapsed slashes are accepted', () => {
  for (const input of [
    'github.com/owner/repo/archive/refs/heads/main.zip',
    'https:/github.com/owner/repo/archive/refs/heads/main.zip',
    '/github.com/owner/repo/archive/refs/heads/main.zip',
  ]) {
    const result = parseTarget(input);
    assert.equal(result.ok, true, input);
    assert.equal(result.target.mode, 'archive', input);
  }
});

test('blob links are rewritten to raw.githubusercontent.com', () => {
  const result = parseTarget('https://github.com/owner/repo/blob/main/docs/read%20me.md');
  assert.equal(result.ok, true);
  assert.equal(result.target.mode, 'raw');
  assert.equal(result.target.host, 'raw.githubusercontent.com');
  assert.equal(result.target.href, 'https://raw.githubusercontent.com/owner/repo/main/docs/read%20me.md');
});

test('an owner literally named blob is not rewritten in the wrong place', () => {
  const result = parseTarget('https://github.com/blob/repo/blob/main/file.txt');
  assert.equal(result.ok, true);
  assert.equal(result.target.href, 'https://raw.githubusercontent.com/blob/repo/main/file.txt');
});

test('github.com/raw links are rewritten to the raw host', () => {
  const result = parseTarget('https://github.com/owner/repo/raw/v1.0.0/file.bin');
  assert.equal(result.ok, true);
  assert.equal(result.target.href, 'https://raw.githubusercontent.com/owner/repo/v1.0.0/file.bin');
});

test('raw.githubusercontent.com links are accepted', () => {
  const result = parseTarget('https://raw.githubusercontent.com/owner/repo/main/README.md');
  assert.equal(result.ok, true);
  assert.equal(result.target.mode, 'raw');
});

test('gist links are accepted and normalised', () => {
  const direct = parseTarget('https://gist.githubusercontent.com/user/abc123/raw/run.py');
  assert.equal(direct.ok, true);
  assert.equal(direct.target.mode, 'gist');

  const page = parseTarget('https://gist.github.com/user/abc123/raw/run.py');
  assert.equal(page.ok, true);
  assert.equal(page.target.href, 'https://gist.githubusercontent.com/user/abc123/raw/run.py');
});

test('git smart HTTP endpoints keep their query string', () => {
  const result = parseTarget('https://github.com/owner/repo.git/info/refs?service=git-upload-pack');
  assert.equal(result.ok, true);
  assert.equal(result.target.mode, 'git');
  assert.equal(
    result.target.href,
    'https://github.com/owner/repo.git/info/refs?service=git-upload-pack',
  );
});

test('git-upload-pack POST target is accepted', () => {
  const result = parseTarget('https://github.com/owner/repo.git/git-upload-pack');
  assert.equal(result.ok, true);
  assert.equal(result.target.mode, 'git');
});

test('push is rejected', () => {
  const result = parseTarget('https://github.com/owner/repo.git/git-receive-pack');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'push');
});

test('public repository routes support read-only browsing', () => {
  for (const url of [
    'https://github.com/owner/repo',
    'https://github.com/owner/repo/releases',
    'https://github.com/owner/repo/tree/main',
    'https://github.com/owner/repo/issues',
  ]) {
    const result = parseTarget(url);
    assert.equal(result.ok, true, url);
    assert.equal(result.target.mode, 'page', url);
  }
});

test('user and organisation profiles are proxied as read-only pages', () => {
  for (const url of [
    'https://github.com/4KAForever11',
    'https://github.com/4KAForever11/',
    'https://github.com/github',
    'https://www.github.com/4KAForever11?tab=repositories',
  ]) {
    const result = parseTarget(url);
    assert.equal(result.ok, true, url);
    assert.equal(result.target.mode, 'profile', url);
    assert.equal(result.target.host, 'github.com', url);
  }
  const tab = parseTarget('https://github.com/4KAForever11?tab=repositories&gh-view=1');
  assert.equal(tab.target.mode, 'profile');
  assert.equal(tab.target.href, 'https://github.com/4KAForever11?tab=repositories');
  assert.equal(parseTarget('github.com/4KAForever11').target.href, 'https://github.com/4KAForever11');
});

test('reserved single-segment GitHub routes are not mistaken for profiles', () => {
  for (const path of ['login', 'settings', 'marketplace', 'search', 'explore', 'notifications', 'orgs', 'topics', 'new', 'pulls', 'issues', 'dashboard', 'sponsors', 'trending', 'about', 'pricing']) {
    const result = parseTarget('https://github.com/' + path);
    assert.equal(result.ok, false, path);
    assert.equal(result.reason, 'webpage', path);
  }
  for (const path of ['4KAForever11.png', 'a_b', '-abc', 'abc-', 'a'.repeat(40)]) {
    const result = parseTarget('https://github.com/' + path);
    assert.equal(result.ok, false, path);
  }
});

test('profile whitelisting uses the owner boundary', () => {
  assert.equal(parseTarget('github.com/owner?tab=repositories', { whitelist: ['/owner/'] }).ok, true);
  assert.equal(parseTarget('github.com/owner/repo', { whitelist: ['/owner/'] }).ok, true);
  assert.equal(parseTarget('github.com/other', { whitelist: ['/owner/'] }).ok, false);
  assert.equal(parseTarget('github.com/owner', { whitelist: ['/owner/repo/'] }).ok, false);
});

test('file preview is opt-in, preserving the direct blob download', () => {
  const file = 'https://github.com/owner/repo/blob/main/a.js';
  assert.equal(parseTarget(file).target.mode, 'raw');
  const preview = parseTarget(file + '?gh-view=1');
  assert.equal(preview.target.mode, 'page');
  assert.equal(preview.target.href, file);
});

test('repository pages respect the configured repository boundary', () => {
  const options = { whitelist: ['/owner/repo/'] };
  assert.equal(parseTarget('github.com/owner/repo', options).ok, true);
  assert.equal(parseTarget('github.com/other/repo?q=/owner/repo/', options).ok, false);
  for (const path of ['settings/profile', 'login/oauth', 'o/r/settings', 'o/r/issues/new']) {
    assert.equal(parseTarget('github.com/' + path).ok, false);
  }
});

test('non-GitHub hosts are rejected', () => {
  for (const url of ['https://example.com/file.zip', 'https://github.com.evil.example/x', 'https://raw.githubusercontent.com.evil.example/x']) {
    const result = parseTarget(url);
    assert.equal(result.ok, false, url);
    assert.equal(result.reason, 'host', url);
    assert.equal(isAllowedHost(new URL(url).hostname), false);
  }
});

test('credentials embedded in upstream URLs are rejected', () => {
  const result = parseTarget('https://user:token@github.com/owner/repo/archive/main.zip');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'credentials');
});

test('incomplete raw URLs are rejected', () => {
  const result = parseTarget('https://raw.githubusercontent.com/owner/repo');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'shape');
});

test('whitelist filters repositories', () => {
  const blocked = parseTarget('https://github.com/other/repo/archive/main.zip', {
    whitelist: ['/owner/'],
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'host');

  const allowed = parseTarget('https://github.com/owner/repo/archive/main.zip', {
    whitelist: ['/owner/'],
  });
  assert.equal(allowed.ok, true);
});

test('extractRawTarget strips only the configured prefix', () => {
  const url = new URL('https://proxy.example/gh/https://github.com/owner/repo/archive/main.zip');
  assert.equal(
    extractRawTarget(url, '/gh/'),
    'https://github.com/owner/repo/archive/main.zip',
  );

  const root = new URL('https://proxy.example/https://github.com/owner/repo/archive/main.zip');
  assert.equal(
    extractRawTarget(root, '/'),
    'https://github.com/owner/repo/archive/main.zip',
  );

  assert.equal(extractRawTarget(new URL('https://proxy.example/other/x'), '/gh/'), null);
});

test('GitHub Pages is separate from download redirects and accepts only an owner subdomain', () => {
  const result = parseTarget('https:/4KAForever11.github.io/rust-dns-tool/?v=1#doc/Home');
  assert.equal(result.target.mode, 'pages');
  assert.equal(result.target.href, 'https://4kaforever11.github.io/rust-dns-tool/?v=1');
  assert.equal(isAllowedHost('4kaforever11.github.io'), false);
  for (const host of ['github.io', 'a.b.github.io', 'a.github.io.example.com', 'notgithub.io',
    'a.github.io:8888', 'user:pass@a.github.io', '-a.github.io']) {
    assert.equal(parseTarget('https://' + host + '/').ok, false, host);
  }
});

test('Pages whitelist checks the site owner and project independently of the query', () => {
  const options = { whitelist: ['/Owner/Docs/'] };
  assert.ok(parseTarget('owner.github.io/docs/assets/app.js', options).ok);
  assert.ok(parseTarget('owner.github.io/', { whitelist: ['/Owner/'] }).ok);
  assert.equal(parseTarget('other.github.io/docs/', options).ok, false);
  assert.equal(parseTarget('owner.github.io/other/?q=/owner/docs/', options).ok, false);
});
