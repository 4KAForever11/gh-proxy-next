# gh-proxy-next

[简体中文](./README.md) | **English**

> A Cloudflare Worker for downloading GitHub files, release assets and source archives, browsing public repositories and profiles, and cloning repositories over HTTPS.
> This rewrite of [hunshcn/gh-proxy](https://github.com/hunshcn/gh-proxy) uses ES modules, has no runtime dependencies, and restricts upstream requests to GitHub hosts.

[![CI](https://github.com/4KAForever11/gh-proxy-next/actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml)
[![Deploy](https://github.com/4KAForever11/gh-proxy-next/actions/workflows/deploy.yml/badge.svg)](../../actions/workflows/deploy.yml)

**Try the [public demo](https://gh-proxy.gdpicp.top)** by placing the proxy URL before a GitHub link.

```text
https://gh-proxy.gdpicp.top/https://github.com/cli/cli/releases/download/v2.40.0/gh_2.40.0_windows_amd64.zip
```

The public instance is for testing. Availability and bandwidth can vary, and requests may be rate-limited. For regular use, deploy your own Worker and replace `gh.example.com` in the examples with your domain.

> **Repository or profile page unavailable?** Traffic on the shared instance has grown. GitHub may rate-limit web requests from its shared network and display `Access has been restricted`. Direct links to release assets, source archives and raw files usually still work without a token. You can also [use a personal token for a public overview](#use-a-personal-token-for-a-public-overview).

```text
https://gh.example.com/https://github.com/cli/cli/releases/download/v2.40.0/gh_2.40.0_windows_amd64.zip
```

You can deploy from the Cloudflare dashboard by pasting the contents of [index.js](./index.js). See [Quick deployment](#quick-deployment) for all three options.

---

## Why this project exists

The original proxy had several limitations that affected downloads and repository browsing.

| Symptom | Cause |
| --- | --- |
| Repository and release pages could return a bare `Not Found` message | Unrecognized paths went to a static fallback site that returned 404. |
| Some requests returned 403 | The original proxy forwarded browser headers such as `Cookie` and `Accept-Encoding` to GitHub. |
| Switching to jsDelivr could break downloads | File size limits and the lack of release asset support made some links unsuitable for that route. |
| Users could not tell which links were supported | Error messages gave little guidance about the difference between a page and a file. |

`gh-proxy-next` validates the destination, explains unsupported links, follows download redirects on the server, and streams files. It also supports `git clone` and includes automated tests and GitHub Actions workflows.

## Supported links

In the examples below, `o` is the owner and `r` is the repository name.

| Input | Destination or behavior |
| --- | --- |
| `github.com/o/r/releases/download/tag/file` | Follows GitHub's redirect to `release-assets.githubusercontent.com` |
| `github.com/o/r/releases/latest/download/file` | Downloads the named asset from the latest release |
| `github.com/o/r/archive/refs/heads/main.zip` | `codeload.github.com` |
| `github.com/o/r/archive/main.tar.gz` | `codeload.github.com` |
| `github.com/o/r/blob/main/path/file` | `raw.githubusercontent.com/o/r/main/path/file` |
| `github.com/o/r/raw/main/path/file` | Same raw file |
| `raw.githubusercontent.com/o/r/main/path/file` | Forwards the request with support for byte ranges |
| `gist.github.com/user/id/raw/file` | `gist.githubusercontent.com` |
| `gist.githubusercontent.com/...` | Forwards the request directly |
| `github.com/o/r.git` for `git clone` or `git fetch` | Uses `info/refs` and `git-upload-pack`. Private repositories can use token authentication. |
| `github.com/USER` | Read-only user or organization profile, including tabs such as `?tab=repositories` |
| `username.github.io/project/` | GitHub Pages sites and their static assets |

### Browse GitHub Pages

Prefix the full site URL with the proxy domain and a slash, or select **GitHub Pages** on the home page. Keep the trailing slash in a project URL, as in this [RustDNS documentation](https://4kaforever11.github.io/rust-dns-tool/) example.

```text
https://gh-proxy.gdpicp.top/https://4kaforever11.github.io/rust-dns-tool/
```

The proxy supports `username.github.io/` and `username.github.io/project/`, including stylesheets, scripts and images. When using `WHITELIST`, specify `/username/` or `/username/project/`. Custom domains and external CDNs are outside the proxy.

Pages sites contain third-party content. Scripts run in a sandbox with temporary preferences that reset on reload. Keep tokens and passwords out of these pages. Form submissions, service workers, external APIs and some dynamic routes may be unavailable.

### Browse public repositories

Prefix the full repository URL with your proxy address and a slash, or choose the repository example on the home page.

```text
https://gh-proxy.gdpicp.top/https://github.com/4KAForever11/gh-proxy-next
```

Read-only browsing covers the repository overview, README, directories, files, commits, issues, pull requests, and releases. Select a file to preview it, **Raw** to get its contents, or **ZIP** to download the default branch. Pasting a `blob` URL directly still returns the raw file.

The Worker disables upstream scripts and discards login credentials when serving pages. Some menus, comments, and external images may be unavailable. Use GitHub directly to sign in, search, comment, or make changes. The proxy does not support `git push`.

### Browse public profiles

Prefix a full GitHub user or organization profile URL with your proxy address and a slash, or choose the profile example on the home page.

```text
https://gh-proxy.gdpicp.top/https://github.com/4KAForever11
```

Read-only pages show the avatar, bio, pinned repositories, achievements, and repository list. The Repositories, Stars, Followers, and Following tabs, along with repository links on the page, stay inside the proxy. Upstream scripts remain disabled; use GitHub directly to sign in or make changes. Reserved GitHub routes such as `/settings` and `/notifications` are not treated as profiles.

## Use a personal token for a public overview

Enter a repository or profile URL such as `https://github.com/4KAForever11/gh-proxy-next` or `https://github.com/4KAForever11` on the home page. Expand **Access settings · GitHub token**, paste a fine-grained token and select **View overview**. Enter the token again for each new lookup. Generated and copied links never include it.

The GitHub REST API provides the repository description, default branch, statistics and root directory, or a profile and up to 100 recently updated public repositories. Directory and page links still use the regular proxy. Authenticated API requests count against your account quota, usually 5,000 requests per hour. Secondary limits also apply. Wait before retrying if limited. See [GitHub REST API rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api).

### Create a fine-grained token

1. Sign in to GitHub and [create a fine-grained token](https://github.com/settings/personal-access-tokens/new), or go to **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. Choose a descriptive **Token name**, a short **Expiration**, and your own account as the **Resource owner**.
3. Under **Repository access**, select **Public repositories**. Keep the default read-only access. Leave private repositories, write permissions and extra account permissions disabled.
4. Select **Generate token** and paste the value starting with `github_pat_` into the dedicated field. Keep it out of URLs, screenshots and issue reports. [Delete the token](https://github.com/settings/personal-access-tokens) when no longer needed or if exposed. See [GitHub's token guide](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens).

**Privacy**. The current site's Worker receives your token in an HTTPS request header and uses it to contact `api.github.com`. The application clears the field after submission and does not log the token or save it in browser storage or shared caches. The operator can still access the token. Use a trusted instance or [deploy your own](#quick-deployment) if privacy is a concern. The Cloudflare token for deployment is a separate credential.

## Quick deployment

### Option 1. Paste the single-file Worker

The [index.js](./index.js) file in the repository root bundles the code in `src/`. You can deploy it without installing any tools.

1. Open [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) and create a Hello World Worker.
2. Replace the sample code with the full contents of [index.js](./index.js) and select **Deploy**.
3. To customize the Worker, add the [configuration variables](#configuration) in **Settings → Variables**.
4. Open `https://gh.example.com/healthz` and check that the JSON response includes `"ok":true`.

> Make code changes in `src/` and run `npm run bundle` to regenerate `index.js`. Rebuilding the bundle overwrites direct edits to it.

### Option 2. Deploy with Wrangler

Use Wrangler to maintain a local working copy and deploy updates from the command line. The project requires Node.js 22.12.0 or later.

```bash
git clone https://github.com/4KAForever11/gh-proxy-next.git
cd gh-proxy-next
npm install
npx wrangler login      # Alternatively, set CLOUDFLARE_API_TOKEN
npm run deploy
```

Wrangler prints the deployed URL, typically `https://gh-proxy-next.<account>.workers.dev`.

### Option 3. Deploy with GitHub Actions

In your own repository, add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` under **Settings → Secrets and variables → Actions**. Push a new tag beginning with `v` to run the tests and deploy.

```bash
git tag v2.0.1
git push origin v2.0.1
```

You can also select **Actions → Deploy → Run workflow**. If either secret is missing, the workflow logs a warning and skips deployment. A passing workflow alone does not confirm that the Worker was updated.

### Connect a custom domain

Under **Settings → Domains & Routes**, add a custom domain such as `gh.example.com`. If you share the domain with other routes, set `PREFIX` to a path such as `/gh/`.

## Visitor statistics

The home page shows the cumulative unique visitor count above the source link. The two counters below store separate totals. Switching between them does not merge past visits.

- **Single-file deployment without a `VISITORS` binding.** The browser requests the site's total from Busuanzi (`cdn.busuanzi.cc`). The service can see the visitor's IP address, browser request headers, and site home page URL. The request excludes cookies, referrer, query parameters, and download links. If the service is blocked or unavailable, the count stays hidden.
- **Deployment with the repository's Wrangler configuration.** The `VISITORS` binding connects to a SQLite-backed Durable Object named `VisitorCounter`. No third-party counter is contacted. The browser stores a random UUID in local storage. The counter retains identifiers and sequence numbers by domain and mount path. Clearing site data or changing browsers counts as a new visit. Browsers with local storage disabled are excluded.

## Configuration

Set these Worker environment variables in the `vars` section of `wrangler.jsonc` or in the dashboard. The defaults below come from the repository's Wrangler configuration. The single-file deployment reports `dev` when `VERSION` is unset.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PREFIX` | `/` | Mount path. With `/gh/`, links start with `https://gh.example.com/gh/https://github.com/...`. |
| `WHITELIST` | Empty | Comma-separated repository path filters. When configured, a target must match at least one entry, such as `/owner/repo/` or `/owner2/`. |
| `UPSTREAM_TIMEOUT_MS` | `0` | Upstream download timeout in milliseconds. Zero disables the timeout for long downloads. |
| `MAX_REDIRECTS` | `8` | Maximum number of download redirects, from 1 to 20. |
| `VERSION` | `2.0.0` | Version shown in the footer and health response. |
| `COMMIT` | Empty | Commit SHA supplied by the deployment workflow to identify the build. |

For example, the following `wrangler.jsonc` fragment limits access to two repository paths.

```jsonc
"vars": {
  "WHITELIST": "/cloudflare/workerd/, /microsoft/vscode/"
}
```

Requests for excluded repositories return HTTP 403 with an explanation.

## Usage

### Download a release asset or source archive

```bash
# Windows
curl -L -O "https://gh.example.com/https://github.com/cli/cli/releases/download/v2.40.0/gh_2.40.0_windows_amd64.zip"

# Linux or macOS
curl -L -o app.tar.gz "https://gh.example.com/https://github.com/o/r/archive/refs/tags/v1.0.0.tar.gz"
```

The proxy passes through `Range`, `If-Range`, and `ETag`. When the upstream server supports byte ranges, you can resume a download with `curl -C -` or use a download manager.

### Clone a repository

```bash
git clone https://gh.example.com/https://github.com/octocat/Hello-World.git
```

For private repositories, use only a proxy you control or trust. Replace `USERNAME` with your GitHub username and enter your access token when Git prompts for a password. This keeps the token out of shell history and the saved remote URL.

```bash
git clone https://USERNAME@gh.example.com/https://github.com/owner/private-repo.git
```

Git uses separate authentication. The proxy drops credentials on ordinary downloads.

### Health check

```bash
curl https://gh.example.com/healthz
# {"ok":true,"name":"gh-proxy-next","version":"2.0.0","commit":null,"prefix":"/","time":"..."}
```

## Development

```bash
npm install
npm test          # Run the local node:test suite
npm run check     # Run a Wrangler dry run to check the bundle and configuration
npm run bundle    # Regenerate index.js in the repository root
npx wrangler dev  # Start the local Worker at http://127.0.0.1:8787
```

### Project layout

```text
index.js      Generated Worker for dashboard deployment
src/
  index.js    Worker entry point and VisitorCounter export
  app.js      Home page, health checks, routing, and errors
  router.js   URL parsing and host allowlist
  web.js      Read-only repository and profile pages and static assets
  overview.js One-time authenticated requests for public overview data
  repository-controls.js  Navigation, document tabs, and outlines
  repository-details.js   Commit metadata and repository sidebar
  visitors.js Visitor counter
  config.js   Environment variables and defaults
  proxy.js    Upstream requests, redirects, header filtering, and streaming
  pages.js    Home page and error page templates
scripts/
  bundle.mjs  Builds the single-file Worker from src/
  smoke.mjs   Checks health, home page, ZIP, byte ranges, CORS, and errors
test/
  router.test.js  Supported URL formats and validation
  proxy.test.js   Redirects, authentication, byte ranges, and retries
  app.test.js     Routing and status codes
  repository-details.test.js  Metadata, navigation, and badges
  visitors.test.js            Visitor statistics
```

Add tests for proxy behavior changes, especially changes to target validation in `src/router.js`. Run `npm run bundle` after editing `src/` so the dashboard version stays in sync.

### Verification checklist

1. Run `npm test` and check that all tests pass.
2. Run `npm run check` to validate the build.
3. Start `npx wrangler dev`. Test the home page, `/healthz`, an archive download, a raw file, a range request, and `git clone`.
4. After deployment, check the version and commit reported by `https://gh.example.com/healthz` against your deployment settings.

## Security

- Upstream access is restricted to GitHub hosts, including `github.com`, `codeload.github.com`, `raw.githubusercontent.com`, GitHub Gist hosts, and GitHub release asset hosts.
- The Worker validates each download redirect and stops if the next host is outside the allowlist.
- It strips upstream response headers such as `Set-Cookie`, `Content-Security-Policy`, and `Strict-Transport-Security` that would otherwise affect the proxy origin.
- It excludes incoming cookies, `cf-*`, and `x-forwarded-*` headers. Only Git and the dedicated overview endpoint use authentication. The overview endpoint calls fixed GitHub API paths and refuses redirects.
- Streaming request and response bodies keeps large transfers out of memory.

## Comparison with the original

| Feature | Original | gh-proxy-next |
| --- | --- | --- |
| Worker format | Service Worker with `addEventListener` | ES module with `export default { fetch }` |
| Dependencies | Requires build tools | No runtime dependencies |
| Deployment | Requires bundling | Paste `index.js` or run `npm run deploy` |
| Unsupported URLs | Static fallback that could return `Not Found` | Error page with supported link formats |
| Host validation | No host allowlist | GitHub hosts only, checked at every redirect |
| jsDelivr | Optional | Removed to avoid size and release asset limitations |
| Request headers | Forwarded in full | Only selected headers are forwarded |
| Redirects | Recursive `proxy()` calls | Server-side handling with a hop limit and connection retries |
| Tests and CI | None | `node:test` and GitHub Actions |
| Home page | Single text field | Validation, examples, health status, light and dark modes, and Chinese and English interfaces |

Both original URL formats still work. The proxy accepts `https://gh.example.com/https://github.com/...` and redirects `https://gh.example.com/?q=https://github.com/...` to the path format with HTTP 301.

## FAQ

**Why do I see a Chinese or English home page after deployment?**

The home page is the default response. Paste a GitHub URL into the form or append the full URL to your proxy domain.

**Why does an older deployment return HTTP 400 for repository pages?**

Replace the Worker code with the latest [index.js](./index.js) and deploy again. Repository browsing needs no additional bindings.

**Should I edit the root `index.js` or the files in `src/`?**

Edit `src/`. Running `npm run bundle` regenerates the single-file Worker and overwrites changes to the generated file.

**Why are downloads slow?**

Performance depends on the network path between your device, Cloudflare, and GitHub's CDN. Compare a direct download with the proxied download using the same file and network.

**Can I proxy GitLab or Gitee?**

No. The project restricts outbound requests to GitHub hosts. See `ALLOWED_HOSTS` in `src/router.js` for the download allowlist.

**Will the free plan cover my traffic?**

That depends on the number of visitors and what they access. One repository page can generate several requests for HTML, stylesheets, and images. Compare your actual usage with your plan limits in the Cloudflare dashboard.

## Credits and license

- [hunshcn/gh-proxy](https://github.com/hunshcn/gh-proxy) inspired the project and its URL format.
- [MIT License](./LICENSE). Copyright 2020 hunshcn and 2026 gh-proxy-next contributors.

If you find this project useful, consider starring the original repository.
