import { escapeHtml as escape } from './pages.js';

function fileUrl(root, ref, path, directory = false) {
  if (typeof ref !== 'string' || typeof path !== 'string') return null;
  const parts = [ref, path].flatMap(value => value.split('/'));
  if (parts.some(part => !part || part === '.' || part === '..')) return null;
  const suffix = parts.map(encodeURIComponent).join('/');
  return directory ? root + '/tree/' + suffix : root + '/blob/' + suffix + '?gh-view=1';
}

// GitHub's overview tabs have href="#" and depend on React. Use the public
// overview manifest for the correct ref and paths, including .github/docs.
export function overviewLinks(json, root) {
  const links = new Map();
  let outline = '';
  let listing = '';
  try {
    const route = JSON.parse(json).payload.codeViewRepoRoute;
    for (const file of route.overview?.overviewFiles || []) {
      if (typeof file?.preferredFileType !== 'string') continue;
      const target = fileUrl(root, file.refName, file.path);
      if (!target) continue;
      links.set(file.preferredFileType, target);
      if (typeof file.tabName === 'string') links.set(file.tabName.toLowerCase(), target);
      if (file.preferredFileType === 'readme' && Array.isArray(file.headerInfo?.toc)) {
        for (const item of file.headerInfo.toc.slice(0, 200)) {
          if (typeof item?.anchor !== 'string' || typeof item.text !== 'string') continue;
          const padding = item.level > 2 ? 18 : 4;
          outline += `<a style="display:block;padding:4px ${padding}px" href="#user-content-${encodeURIComponent(item.anchor)}">${escape(item.text)}</a>`;
        }
      }
    }
    for (const item of route.tree?.items?.slice(0, 200) || []) {
      const directory = item?.contentType === 'directory';
      if (!directory && item?.contentType !== 'file') continue;
      const target = fileUrl(root, route.refInfo?.name, item.path, directory);
      if (target) listing += `<a style="display:block;padding:4px" href="${target}">${escape(item.path)}${directory ? '/' : ''}</a>`;
    }
  } catch {
    // Older or oversized payloads still have the ordinary directory links.
  }
  return { links, outline, listing };
}

function menu(label, content, style = '') {
  return `<details style="position:relative"><summary style="cursor:pointer;padding:6px 10px;white-space:nowrap;border-radius:6px;${style}">${label}</summary>
    <div style="position:absolute;right:0;z-index:100;width:min(320px,80vw);max-height:50vh;overflow:auto;overflow-wrap:anywhere;padding:12px;background:var(--bgColor-default,#fff);border:1px solid #8886;border-radius:6px">
    ${content}</div></details>`;
}

function asLink(el, url) {
  el.tagName = 'a';
  for (const attr of ['type', 'aria-haspopup', 'aria-expanded', 'aria-controls', 'aria-current']) el.removeAttribute(attr);
  el.setAttribute('href', url);
}

export function addReadOnlyControls(rewriter, root, rawPath, origin) {
  rewriter.on('button[data-telemetry-action="code_view.ref_selector.open"]', {
    element(el) { asLink(el, root + '/branches'); },
  });
  if (rawPath.startsWith('/raw/')) {
    rewriter.on('button[data-testid="download-raw-button"]', { element(el) {
      asLink(el, root + rawPath);
      el.setAttribute('download', '');
      el.setAttribute('aria-label', 'Download raw file');
    } });
    return;
  }
  // The mobile "View all files" button requires React. Show all rows directly.
  rewriter.on('tr.react-directory-row.truncate-for-mobile', { element(el) {
    el.setAttribute('class', el.getAttribute('class').replace('truncate-for-mobile', ''));
  } }).on('tr[data-testid="view-all-files-row"]', { element(el) { el.remove(); } });
  if (rawPath && rawPath !== '/') return;

  let json = '';
  let docs = new Map();
  let outline = '';
  let listing = '';
  rewriter
    .on('script[data-target="react-app.embeddedData"]', {
      text(chunk) {
        if (json.length <= 1024 * 1024) json += chunk.text;
        if (chunk.lastInTextNode) {
          ({ links: docs, outline, listing } = overviewLinks(json, root));
          json = '';
        }
      },
    })
    .on('a[data-telemetry-action^="repo.overview.view_"],a[href$="-ov-file"]', { element(el) {
      const action = el.getAttribute('data-telemetry-action');
      const key = action ? action.slice('repo.overview.view_'.length).replace('security_policy', 'security')
        : el.getAttribute('href').slice(1, -8).toLowerCase().replace(/-\d+$/, '');
      if (docs.has(key)) asLink(el, docs.get(key));
    } })
    .on('article.markdown-body a[href^="#"]', { element(el) {
      const hash = el.getAttribute('href');
      if (hash.length > 1 && !hash.startsWith('#user-content-')) el.setAttribute('href', '#user-content-' + hash.slice(1));
    } })
    .on('button[data-telemetry-action="repo.overview.open_outline_menu"]', { element(el) {
      if (!outline) return el.remove();
      el.replace(menu('目录', outline), { html: true });
    } })
    .on('span[class*="FilesSearchBox"],button[data-telemetry-action="repo.overview.open_file_search"]', { element(el) {
      if (!listing) return el.remove();
      el.replace(menu('Go to file', listing), { html: true });
    } })
    .on('button[data-telemetry-action="repo.overview.open_more_actions_menu"]', { element(el) {
      el.replace(menu('更多', `<a href="${root}/branches">Branches</a> · <a href="${root}/tags">Tags</a> · <a href="${root}/commits">Commits</a>`), { html: true });
    } })
    .on('main button[data-variant="primary"][aria-haspopup="true"]', { element(el) {
      const clone = escape(origin) + root + '.git';
      const content = `<strong>HTTPS</strong><code style="display:block;user-select:all;margin:8px 0 16px">${clone}</code>
        <a href="${root}/archive/HEAD.zip">Download ZIP</a>`;
      el.replace(menu('Code', content, 'background:#1f883d;color:white;font-weight:600'), { html: true });
    } });
}
