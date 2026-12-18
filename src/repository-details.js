import { escapeHtml as escape } from './pages.js';

// GitHub fills these placeholders after hydration. Fetch only the public JSON
// for the current repository, with no inbound cookies or authorization.
async function details(repo, endpoint, fetcher) {
  try {
    const response = await fetcher(`https://github.com/${repo}/${endpoint}`, {
      headers: { accept: 'application/json', 'x-requested-with': 'XMLHttpRequest', 'user-agent': 'gh-proxy-next' },
      redirect: 'manual', signal: AbortSignal.timeout(4000),
      cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 60, '400-599': 0 } },
    });
    if (response.ok && response.headers.get('content-type')?.includes('application/json')) {
      return await response.json();
    }
  } catch {
    // Missing or delayed metadata must not interrupt the streamed repository.
  }
  return null;
}

function dateLabel(date) {
  return /^\d{4}-\d\d-\d\dT/.test(date) ? date.slice(0, 10) : '';
}

function link(href, label) {
  return `<a class="Link--secondary" href="${escape(href)}">${escape(label)}</a>`;
}

export function commitLink(entry, root) {
  if (!/^[a-f0-9]{40}$/i.test(entry?.oid)) return '';
  // Keep only plain text, never inject upstream commit HTML.
  const source = entry.shortMessageHtmlLink?.value ?? entry.shortMessageHtmlLink;
  const label = typeof source === 'string' ? source.replace(/<[^>]*>/g, '')
    .replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'").replaceAll('&amp;', '&').trim() : '';
  return link(root + '/commit/' + entry.oid, label || entry.oid.slice(0, 7));
}

function sidebar(section, data, root, prefix) {
  if (section === 'releases') {
    const release = data?.latestRelease;
    const date = dateLabel(release?.publishedAt);
    return link(root + '/releases', release?.name || '查看 Releases') +
      (date ? `<div class="color-fg-muted f6">${date}</div>` : '');
  }
  if (section === 'packages' && Number.isInteger(data?.packageCount)) {
    return data.packageCount ? escape(data.packageCount) + ' packages' : '暂无发布的软件包';
  }
  if (section === 'languages' && Array.isArray(data?.languages)) {
    return data.languages.filter(item => Number.isFinite(item?.percentage)).map(item =>
      `<span style="display:inline-block;margin-right:8px">${escape(item.name)} ${item.percentage}%</span>`
    ).join('') || '暂无语言数据';
  }
  if (section === 'contributors' && Array.isArray(data?.contributors)) {
    return data.contributors.slice(0, 12).map(person => {
      const avatar = URL.parse(person?.avatarUrl);
      const name = escape(person?.login || '');
      if (avatar?.origin !== 'https://avatars.githubusercontent.com' || avatar.username || avatar.password) return name;
      const src = prefix + '_static/' + avatar.host + avatar.pathname + avatar.search;
      return `<img src="${escape(src)}" title="${name}" alt="${name}" width="32" height="32" style="border-radius:50%;margin-right:4px">`;
    }).join(' ') || '暂无贡献者';
  }
  return '暂时无法获取';
}

export function addRepositoryDetails(rewriter, repo, path, config, fetcher) {
  const root = config.prefix + 'https://github.com/' + repo;
  const route = path.slice(repo.length + 2);
  const file = route.startsWith('blob/');
  const ref = route ? route.slice(5) : 'HEAD';
  const latest = details(repo, 'latest-commit/' + ref, fetcher);
  rewriter
    .on('.Skeleton[data-testid="loading"]', { async element(el) {
      const commit = await latest;
      const title = commitLink(commit, root);
      const author = escape(commit?.author?.login || '');
      el.replace(title ? `<div class="css-truncate css-truncate-overflow">${author} · ${title} · ${dateLabel(commit.date)}</div>`
        : link(root + '/commits', '查看提交历史'), { html: true });
    } });
  if (file) return;

  const rows = details(repo, 'tree-commit-info/' + ref, fetcher);
  let entry;
  rewriter
    .on('tr.react-directory-row', { element() { entry = undefined; } })
    .on('tr.react-directory-row a[title][href]', { async element(el) {
      const entries = (await rows)?.entries;
      const name = el.getAttribute('title');
      if (entries && Object.hasOwn(entries, name)) entry = entries[name];
    } })
    .on('.react-directory-row-commit-cell .Skeleton', { element(el) {
      const message = commitLink(entry, root) || '—';
      el.replace(`<div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${message}</div>`, { html: true });
    } })
    .on('.react-directory-commit-age .Skeleton', { element(el) {
      el.replace(dateLabel(entry?.date) || '—');
    } });

  if (route) return;
  const sections = new Map(['releases', 'packages', 'contributors', 'languages']
    .map(key => [key, details(repo, '_sidebar/' + key, fetcher)]));
  let heading = '';
  rewriter
    .on('div[class*="sidebarSection"] h2', {
      element() { heading = ''; },
      text(chunk) { heading += chunk.text; },
    })
    .on('div[class*="sidebarSection"] [data-component="SkeletonText"]', { async element(el) {
      const key = heading.trim().toLowerCase();
      if (!sections.has(key)) return el.remove();
      const data = await sections.get(key);
      sections.delete(key);
      el.replace(sidebar(key, data, root, config.prefix), { html: true });
    } });
}
