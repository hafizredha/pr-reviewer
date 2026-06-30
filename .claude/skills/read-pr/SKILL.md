---
name: read-pr
description: Fetch and parse a GitHub Pull Request (details, diff, files, commits, reviews) and submit review decisions. Use when working on PR-URL parsing, the GitHub REST integration, or the approve/request-changes flow.
---

# Read PR — GitHub integration

Fetches everything about a PR from the GitHub REST API and submits review
decisions back. No local filesystem involved (that's [local-preview]).

## Files
- `src/lib/github.ts` — API client. `parsePRUrl(url)`, `fetchPRData(owner, repo, n)`,
  `submitReview(owner, repo, n, event, body)`. Auto-paginates via `githubFetchAll()`.
- `src/lib/types.ts` — `GitHubPR`, `GitHubFile`, `GitHubCommit`, `GitHubReview`,
  `PRData`, `ParsedPRUrl`.
- `src/app/api/github/pr/route.ts` — `GET /api/github/pr?url=<encoded>` → `PRData`.
- `src/app/api/github/approve/route.ts` — `POST` `{owner, repo, pullNumber, event, body}`.

## Key behaviour
- `parsePRUrl` accepts the three GitHub URL shapes (full URL, `owner/repo#n`, api URL).
- `fetchPRData` appends `owner`/`repo` onto the returned `pr` object (the rest of the
  app relies on `pr.owner` / `pr.repo`).
- Errors are mapped explicitly: 401 (bad token), 403 (rate limit / scope), 404
  (missing or private), with helpful messages — preserve this.
- Review `event` is one of `APPROVE | REQUEST_CHANGES | COMMENT`. A body is REQUIRED
  for `REQUEST_CHANGES`.

## Auth
`GITHUB_TOKEN` in `.env.local` (scopes: repo, pull_request). Needed for private repos
(all SourceFlow repos are private under `github.com/sourceflow-uk/*`).

## Safety
NEVER auto-submit a review — submission happens only on explicit user action in the UI.
NEVER auto-approve.
