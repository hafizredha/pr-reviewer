import { GoogleGenerativeAI } from "@google/generative-ai";
import type { AIAnalysis, PRData, GitHubFile } from "./types";

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY!);

const MAX_PATCH_CHARS = 3000;
const MAX_FILES_IN_PROMPT = 30;

function truncatePatch(patch: string, maxChars: number): string {
  if (patch.length <= maxChars) return patch;
  const half = Math.floor(maxChars / 2);
  return (
    patch.slice(0, half) +
    `\n\n... [${patch.length - maxChars} chars truncated] ...\n\n` +
    patch.slice(-half)
  );
}

function buildFilesSection(files: GitHubFile[]): string {
  const filesToShow = files.slice(0, MAX_FILES_IN_PROMPT);
  const skipped = files.length - filesToShow.length;

  const sections = filesToShow.map((f) => {
    const header = `### ${f.filename} (${f.status}) +${f.additions}/-${f.deletions}`;
    if (!f.patch) return `${header}\n[Binary or no diff available]`;
    return `${header}\n\`\`\`diff\n${truncatePatch(f.patch, MAX_PATCH_CHARS)}\n\`\`\``;
  });

  if (skipped > 0) {
    sections.push(`\n... and ${skipped} more files (truncated for context)`);
  }

  return sections.join("\n\n");
}

function buildPrompt(prData: PRData): string {
  const { pr, files, commits, reviews } = prData;

  const commitMessages = commits
    .slice(0, 20)
    .map((c) => `- ${c.commit.message.split("\n")[0]}`)
    .join("\n");

  const existingReviews = reviews
    .filter((r) => r.body)
    .slice(0, 5)
    .map((r) => `- ${r.user.login} (${r.state}): ${r.body?.slice(0, 200)}`)
    .join("\n");

  return `You are a senior software engineer performing a thorough pull request review.

## Pull Request Details
- **Title**: ${pr.title}
- **Author**: ${pr.user.login}
- **Base Branch**: ${pr.base.ref}  →  **Head Branch**: ${pr.head.ref}
- **Repository**: ${pr.owner}/${pr.repo}
- **Files Changed**: ${pr.changed_files}  |  **Additions**: +${pr.additions}  |  **Deletions**: -${pr.deletions}
- **Commits**: ${pr.commits}

## Description
${pr.body || "_No description provided_"}

## Commits
${commitMessages || "_No commits_"}

${existingReviews ? `## Existing Reviews\n${existingReviews}\n` : ""}

## Changed Files
${buildFilesSection(files)}

---

Analyze this pull request comprehensively. Focus on:
1. **Correctness** — logic errors, edge cases, off-by-ones, null handling
2. **Security** — injection, auth bypass, data exposure, insecure patterns
3. **Performance** — N+1 queries, memory leaks, unnecessary computations
4. **Code quality** — naming, complexity, duplication, SOLID principles
5. **Testing** — missing tests, inadequate coverage, flaky patterns
6. **Documentation** — missing comments for complex logic, outdated docs

Return a JSON object matching this exact schema:
{
  "summary": "string (2-4 sentence overview of what this PR does and its overall quality)",
  "riskLevel": "low" | "medium" | "high" | "critical",
  "riskReason": "string (1-2 sentences explaining the risk level)",
  "issues": [
    {
      "severity": "critical" | "major" | "minor" | "info",
      "title": "string",
      "description": "string",
      "file": "string (optional)",
      "line": number (optional),
      "suggestion": "string (optional, concrete fix)"
    }
  ],
  "suggestions": [
    {
      "title": "string",
      "description": "string",
      "priority": "high" | "medium" | "low"
    }
  ],
  "codeQuality": {
    "score": number (1-10),
    "observations": ["string"]
  },
  "securityConcerns": ["string"],
  "testingNotes": "string",
  "reviewRecommendation": "approve" | "request_changes" | "comment",
  "reviewComment": "string (professional review comment suitable for posting to GitHub)"
}

IMPORTANT: Return ONLY the JSON object, no markdown fences, no preamble.`;
}

// Models tried in order. If one is overloaded (503), fall through to the next.
const MODEL_CHAIN = ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-2.5-flash-lite"];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function isRetryable(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /\b(503|429|500|overloaded|high demand|Service Unavailable)\b/i.test(msg);
}

// Calls Gemini, retrying transient overloads with exponential backoff,
// then falling back across MODEL_CHAIN if a model stays unavailable.
async function generateWithFallback(prompt: string): Promise<string> {
  let lastErr: unknown;

  for (const modelName of MODEL_CHAIN) {
    const model = genAI.getGenerativeModel({
      model: modelName,
      generationConfig: {
        responseMimeType: "application/json",
        maxOutputTokens: 8192,
      },
    });

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const result = await model.generateContent(prompt);
        return result.response.text();
      } catch (err) {
        lastErr = err;
        if (!isRetryable(err)) throw err;
        // Backoff: 1s, 2s, 4s — then move to the next model in the chain.
        if (attempt < 2) {
          await sleep(1000 * 2 ** attempt);
        }
      }
    }
  }

  throw new Error(
    `All models unavailable after retries. Last error: ${
      lastErr instanceof Error ? lastErr.message : String(lastErr)
    }`
  );
}

export async function analyzePR(prData: PRData): Promise<AIAnalysis> {
  const prompt = buildPrompt(prData);

  let jsonStr = (await generateWithFallback(prompt)).trim();

  // Strip markdown fences if present
  const fenceMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenceMatch) jsonStr = fenceMatch[1].trim();

  // Find the outermost JSON object
  const start = jsonStr.indexOf("{");
  const end = jsonStr.lastIndexOf("}");
  if (start !== -1 && end !== -1) {
    jsonStr = jsonStr.slice(start, end + 1);
  }

  try {
    const analysis = JSON.parse(jsonStr) as AIAnalysis;
    if (!analysis.issues) analysis.issues = [];
    if (!analysis.suggestions) analysis.suggestions = [];
    if (!analysis.securityConcerns) analysis.securityConcerns = [];
    if (!analysis.codeQuality) analysis.codeQuality = { score: 5, observations: [] };
    return analysis;
  } catch (err) {
    throw new Error(`Failed to parse AI response as JSON: ${err}\n\nRaw response:\n${jsonStr.slice(0, 500)}`);
  }
}

export async function* analyzePRStream(prData: PRData): AsyncGenerator<string> {
  const prompt = buildPrompt(prData);

  const model = genAI.getGenerativeModel({
    model: "gemini-2.5-flash",
    generationConfig: { maxOutputTokens: 8192 },
  });

  const result = await model.generateContentStream(prompt);

  for await (const chunk of result.stream) {
    const text = chunk.text();
    if (text) yield text;
  }
}
