---
name: local-preview
description: Local sync + live preview of a PR — find/clone the repo, checkout the PR branch, pull SourceFlow CMS content, resolve which pages a change affects, and run the dev server in an iframe. Use for anything touching the local agent, SourceFlow repo structure, route resolution, or the preview server.
---

# Local Preview — sync a PR locally and preview the change

A separate **local agent** (Express + ws on port 3001, `local-agent/`) does the
filesystem work; the Next.js app proxies to it via `/api/agent/[...path]`. Run both
with `npm run dev:all`. The agent loads the root `.env.local` itself
(`local-agent/lib/load-env.ts`) — **restart the agent after changing env or agent code.**

## Pipeline & files
| Step | File / function |
|---|---|
| Find local repo (scan dirs) | `repo-matcher.ts` (`findLocalRepo`) — `REPO_SCAN_DIRS` env (currently `~/Documents`) |
| Clone + npm install + `sourceflow init` | `env-setup.ts` (`cloneRepo`) |
| GitHub Packages auth in `~/.npmrc` | `env-setup.ts` (`ensureGithubPackagesAuth`) |
| Checkout PR branch (+fork remotes) | `pr-checkout.ts` (`checkoutPRBranch`) |
| Refresh CMS content (reset/init) | `env-setup.ts` (`refreshSourceflowContent`) — called after checkout |
| Resolve changed files → pages/components | `route-resolver.ts` (`resolveRoutes`, `walkUpToSurfaces`) |
| Start dev server / webpack-vs-Turbopack | `preview-server.ts` (`startPreview`, `resolveDevSteps`) |
| Command safety allowlist | `command-runner.ts` (`isSafeCommand`) |
| HTTP/WS endpoints | `index.ts` (`/scan-repos`, `/setup-repo`, `/checkout-pr`, `/resolve-routes`, `/start-preview`, `/stop-preview`) |
| UI flow | `src/components/LocalSync.tsx` |

## Target repos are SourceFlow recruitment sites
Repos in `~/Documents` (e.g. `eames-consulting`, `srx`) follow a SourceFlow layout.
**Two generations exist — handle both:**
- **Older (Pages Router):** `src/pages/**/*.page.{js,jsx}` (`pageExtensions:["page.jsx","page.js"]`),
  components in `src/builder/<Name>` + `src/components/<Name>`.
- **Newer "aurelius-template" (App Router):** `src/app/**/page.{js,jsx,tsx}` with route
  groups `(root)`/`(components)`, components in `src/builder` + `src/custom` + `src/core`,
  alias `@sf` → `./.sourceflow/`.

### Resolving "which page shows this change" (`route-resolver.ts`)
1. `.sourceflow/dynamic_pages.json` — array of pages: `{url_slug, title, is_draft, content[]}`.
   Each `content[]` block is `{id, component, props}`; match `content[].component === <Name>`
   to find pages using a component. Route = `/<url_slug>`.
2. Page files → routes (both routers; route groups `(x)` and parallel `@x` stripped;
   `[...]`/`[[...]]` catch-alls flagged as "affects all dynamic pages").
3. **Deep files** (`src/ui/`, `src/hooks/`, style `.scss`, etc.) aren't in the CMS.
   `walkUpToSurfaces` does a **reverse import-graph walk**: find importers of the changed
   file, climb until reaching a top-level builder/custom component (→ map via dynamic_pages)
   or a page file (→ route). Style files walk from their containing component dir (not the
   generic `styles` name); generic basenames are ignored to avoid false positives.
4. Component "surface" = the PascalCase segment that is the DIRECT child of a component
   root (`custom/Form`, `builder/HeroBanner`); deeper primitives (`custom/ui/FormUI`) are
   intermediates the walk climbs past.

### Isolated component preview
`components.page.js` (Pages Router, route `/components`) / `components-standalone`
(App Router) renders blocks posted via `window.postMessage({type:"SET_CONTENT", message})`.
LocalSync loads it in the iframe and posts a component's real `content` blocks from
dynamic_pages.json to preview one component alone.

## Content-pull flow (creates `.sourceflow/`, gitignored, needed before dev AND resolve)
- **Clone (new):** `git clone` → `npm install` → `npx sourceflow init <name>` (init runs
  AFTER install — the CLI lives in node_modules; there is NO standalone `sourceflow` CLI).
- **Checkout (existing):** after checkout, `npx sourceflow reset` (latest CMS) if
  `.sourceflow/config.json` exists, else `init <name>`.
- **Preview:** runs `dev`; falls back to `init <name> && dev` only if
  `.sourceflow/dynamic_pages.json` is missing.
- `<name>` = `baseUrl` subdomain in `.sourceflow/config.json` (`srx.sites.sourceflow.co.uk`
  → `srx`), else repo folder name. Detect SourceFlow by `@sourceflow-uk/*` deps in
  package.json (NOT the `.sourceflow/` dir — gitignored, absent on fresh clone).
- `init`/`reset` need internet, **no CMS auth/token**.

## Private packages (GitHub Packages)
SourceFlow repos pull private `@sourceflow-uk/*` from `npm.pkg.github.com`. The committed
`.npmrc` has the registry mapping but no token. `ensureGithubPackagesAuth` writes
`//npm.pkg.github.com/:_authToken=<GITHUB_TOKEN>` into the **system `~/.npmrc`** before
install (never the repo's tracked `.npmrc`).

## Preview always runs on webpack (Turbopack workaround)
Next 16's `next dev` defaults to Turbopack, whose worker errors
("Unexpected response from worker") and reload-loops in Firefox **and also hangs serving
nothing at all (ERR_EMPTY_RESPONSE) on large SourceFlow sites in any browser** — the server
listens but never responds. So LocalSync now always sends `preferWebpack:true` (not just for
Firefox); `resolveDevSteps` forces `next dev --webpack`, expanding an
`npm-run-all`/`run-s`/`run-p` dev script and swapping only the `next dev` step. **Version-gated:**
only applied when the installed Next major is **>=16** (`nextMajorVersion`) — older Pages-Router
sites already use webpack and reject the `--webpack` flag, so they run the dev script unchanged.

## Preview process lifecycle (avoid orphaned servers)
The dev server is spawned `detached:true` (its own process group); `stopPreview` kills the
whole group via `process.kill(-pid, …)`. Without this, SIGTERM hits only the npm/npx wrapper
and the `next-server` grandchild is orphaned — it keeps holding its port, so each relaunch
creeps to the next port (3000→3002→3003…) and the URL we report can point at a stale, hung
server. The PR-reviewer app itself is on 3000 and the agent on 3001, so previews land on 3002+.

## Safety (never violate)
- EVERY local-mutating action (checkout, clone) requires explicit user click.
- NEVER run unsafe/PR-supplied shell commands — allowlist git/npm/npx/node/yarn/pnpm in
  `command-runner.ts`; custom preview commands are validated against it.
- NEVER delete repos or push to main.
