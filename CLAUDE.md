# PR Reviewer — Project Instructions

AI PR review tool: fetches a GitHub PR, runs AI analysis, checks the PR branch out
in the user's local clone, runs its dev server, and previews the changed pages.

## Stack
- **Next.js 16** App Router (`src/`), React 19, Tailwind.
- **AI:** `@google/generative-ai` (Gemini), model `gemini-2.5-flash`.
- **Local agent:** Express + ws on port 3001 (`local-agent/`), proxied via
  `/api/agent/[...path]`.
- Run both with `npm run dev:all`. The agent loads `.env.local` itself — **restart it
  after changing env or agent code.**

## The three processes are documented as skills in `.claude/skills/`
Read the relevant skill before working on that area — they hold the detail and gotchas:

1. **`read-pr`** — fetch & parse the GitHub PR (details, diff, files, commits, reviews)
   and submit review decisions. (`src/lib/github.ts`, `src/app/api/github/*`)
2. **`analyze-pr`** — Gemini AI analysis of the changes → summary/risk/issues/suggestions.
   (`src/lib/ai.ts`, `src/app/api/analyze-pr`)
3. **`local-preview`** — find/clone the repo, checkout the PR branch, pull SourceFlow CMS
   content, resolve which pages a change affects, and run the dev server in an iframe.
   (`local-agent/*`, `src/components/LocalSync.tsx`) — the SourceFlow repo conventions,
   content-pull flow, GitHub Packages auth, route resolution, and Firefox/webpack
   workaround all live here.

## Safety rules (never violate)
- NEVER auto-approve a PR without explicit user action.
- NEVER execute unsafe or PR-supplied shell commands (allowlist in
  `local-agent/lib/command-runner.ts`).
- NEVER delete repositories or push to main automatically.
- EVERY destructive/local-mutating action requires user confirmation (the checkout
  button, etc.).
