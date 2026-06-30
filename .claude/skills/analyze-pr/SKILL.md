---
name: analyze-pr
description: AI analysis of a PR's changes using the Gemini API — summary, risk level, issues, suggestions, review recommendation. Use when working on the AI prompt, model selection, JSON parsing, or the Gemini key/quota setup.
---

# Analyze PR — Gemini AI review

Takes `PRData` (from [read-pr]) and returns a structured `AIAnalysis`.

## Files
- `src/lib/ai.ts` — `analyzePR(prData)` and `analyzePRStream(prData)`. Builds the prompt,
  calls Gemini, strips fences, parses JSON, fills defaults.
- `src/app/api/analyze-pr/route.ts` — `POST /api/analyze-pr` body = `PRData` → `AIAnalysis`.
- `src/lib/types.ts` — `AIAnalysis`, `AIIssue`, `AISuggestion`, `RiskLevel`.
- `src/components/AIAnalysis.tsx` — renders risk badge, issues, suggestions, score.

## Model & resilience
- SDK: `@google/generative-ai`. **Model: `gemini-2.5-flash`** (a thinking model).
- Do NOT use `gemini-2.0-flash` — it has `limit: 0` free quota on this account (429).
- `generateWithFallback()` retries transient errors (503/429/500/overloaded) with
  exponential backoff (1s→2s→4s), then falls back across
  `gemini-2.5-flash → gemini-2.0-flash → gemini-2.5-flash-lite`.
- Uses `responseMimeType: "application/json"` so Gemini returns JSON directly.
- Prompt truncates patches to 3000 chars, max 30 files.

## Output schema (`AIAnalysis`)
`summary`, `riskLevel` (low|medium|high|critical), `riskReason`, `issues[]`
(severity/title/description/file?/line?/suggestion?), `suggestions[]`,
`codeQuality{score, observations[]}`, `securityConcerns[]`, `testingNotes`,
`reviewRecommendation`, `reviewComment`.

## Key (`GEMINI_API_KEY` in `.env.local`)
- New AI Studio keys are **auth keys** (prefix `AQ.`) bound to a service account —
  this is a valid format, not an error.
- Must pass via `x-goog-api-key` header (the SDK does this).
- The **Generative Language API must be enabled** on the key's Google Cloud project,
  or you get `401 ACCESS_TOKEN_TYPE_UNSUPPORTED`. Enable at
  console.cloud.google.com/apis/library/generativelanguage.googleapis.com.
- A `429 limit: 0` means that *model's* free quota is zero (not an auth problem) —
  switch models (2.5-flash works).
